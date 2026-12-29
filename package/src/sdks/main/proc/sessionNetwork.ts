// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { attempt, type Core } from "./answers.ts";
import type { statuses } from "./coreStatus.ts";
import { utf8 } from "./filePaths.ts";

const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
export type NetworkRule = {
	/** Exact canonical origin only. No paths, credentials, wildcards or query strings. */
	origin: string;
	method?: typeof methods[number];
} & (
	| { action: "observe" | "block" }
	| { action: "setHeader"; name: "X-Electrobun-Client" | "X-Electrobun-Channel"; value: string }
);

export type SessionNetworkOptions = {
	/** Explicit HTTP proxy without authentication or bypass options. */
	proxy?: string;
	/** First matching rule wins. Header values must be non-secret application labels. */
	rules?: readonly NetworkRule[];
};
export type NetworkStatus = typeof statuses[number];
export type NetworkSnapshotResult =
	| { status: "ok"; matches: readonly (number | null)[] }
	| { status: Exclude<NetworkStatus, "ok"> };

function validPartition(partition: string) {
	if (typeof partition !== "string") return false;
	const name = /^(?:persist:)?([a-z][a-z0-9_-]{0,47})$/.exec(partition)?.[1];
	return !!name && !["default", "system", "private"].includes(name);
}

function validEndpoint(text: string, proxy: boolean) {
	if (typeof text !== "string" || text.length > 280) return false;
	const match = /^(https?):\/\/([a-z0-9.-]+)(?::([1-9][0-9]{0,4}))?$/.exec(text);
	if (!match) return false;
	const host = match[2]!;
	if (host.length > 253 || host.split(".").some(label =>
		!label || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) return false;
	try {
		const url = new URL(text);
		// URL parsing also rejects invalid ports and non-canonical numeric aliases.
		return url.hostname === host && (proxy ? match[1] === "http" && !!match[3] : url.origin === text);
	} catch {
		return false;
	}
}

function encode(options: SessionNetworkOptions) {
	if (!options || typeof options !== "object" || Array.isArray(options) ||
		Object.keys(options).some(key => key !== "rules" && key !== "proxy")) return;
	const { proxy, rules } = options;
	if (proxy !== undefined && !validEndpoint(proxy, true)) return;
	if (rules !== undefined && (!Array.isArray(rules) || rules.length > 64)) return;
	if (!proxy && !rules?.length) return;
	const clean: NetworkRule[] = [];
	for (const rule of rules ?? []) {
		if (!rule || typeof rule !== "object") return;
		const { action, method, origin } = rule;
		if (!validEndpoint(origin, false) || (method !== undefined && !methods.includes(method))) return;
		const fields = ["origin", "method", "action"];
		const base = method === undefined ? { origin } : { origin, method };
		if (action === "setHeader") {
			const { name, value } = rule;
			if (!origin.startsWith("https://") || (name !== "X-Electrobun-Client" && name !== "X-Electrobun-Channel") ||
				typeof value !== "string" || !/^[a-zA-Z0-9._-]{1,64}$/.test(value)) return;
			fields.push("name", "value");
			clean.push({ ...base, action, name, value });
		} else if (action === "observe" || action === "block") {
			clean.push({ ...base, action });
		} else return;
		if (Object.keys(rule).some(key => !fields.includes(key))) return;
	}
	const json = JSON.stringify({ proxy, rules: rules === undefined ? undefined : clean });
	return utf8(json) <= 32768 ? json : undefined;
}

export function createSessionNetwork(core: Core) {
	return {
		/** Configure once before the partition's first use. Only native WebViews can use configured partitions. */
		configureNetwork(partition: string, options: SessionNetworkOptions): NetworkStatus {
			if (!validPartition(partition)) return "invalid_argument";
			const config = encode(options);
			if (!config) return "invalid_argument";
			return core.status("electrobunConfigureSessionNetwork", { partition, config });
		},
		/** Cumulative counts in rule order. A null entry means this engine cannot count matches. */
		readNetwork(partition: string): NetworkSnapshotResult {
			if (!validPartition(partition)) return { status: "invalid_argument" };
			const read = attempt(() => core.call("electrobunReadSessionNetwork", { partition }));
			if (read.status !== "ok") return read;
			const matches = read.value?.matches;
			if (Array.isArray(matches) && matches.length <= 64 && matches.every(
				count => count === null || (Number.isSafeInteger(count) && count >= 0),
			)) return { status: "ok", matches };
			// A malformed snapshot must not expose arbitrary native fields.
			return { status: "failed" };
		},
	};
}
