import { run } from "cottontail:process";
import { refuseOptions } from "./unsupported.ts";

type Endpoint = { address: string; family: "ipv4" | "ipv6" };
/** What macOS's own resolver says about a name. Tests replace it. */
export const resolver = {
	ask: async (host: string): Promise<string> => (await run(["/usr/bin/dscacheutil", "-q", "host", "-a", "name", host], { env: {}, timeout: 30000 })).stdout,
};

/** For net and sessions, which share the system's resolver. */
export async function resolveHost(api: string, host: string, options: Electron.ResolveHostOptions = {}): Promise<{ endpoints: Endpoint[] }> {
	if (typeof host !== "string") throw new TypeError("host must be a string");
	refuseOptions(api, options, ["source", "cacheUsage", "secureDnsPolicy"]);
	const { queryType } = options;
	if (queryType !== undefined && queryType !== "A" && queryType !== "AAAA") throw new TypeError(`Invalid queryType: ${queryType}`);
	const none = () => new Error("net::ERR_NAME_NOT_RESOLVED");
	const bare = host.replace(/^\[(.*)\]$/, "$1");
	let all: Endpoint[];
	if (/^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) all = [{ address: bare, family: "ipv4" }];
	else if (bare.includes(":")) all = [{ address: bare, family: "ipv6" }];
	// Only what can be a name goes to the program.
	else if (!/^[a-z\d_]([a-z\d_.-]{0,252})$/i.test(host)) throw none();
	else {
		all = [];
		for (const [, six, address] of (await resolver.ask(host)).matchAll(/^ip(v6)?_address: (\S+)$/gm)) {
			const family = six ? "ipv6" : "ipv4";
			if (!all.some((e) => e.address === address)) all.push({ address: address!, family });
		}
	}
	const endpoints = all.filter((e) => !queryType || e.family === (queryType === "A" ? "ipv4" : "ipv6"));
	if (!endpoints.length) throw none();
	return { endpoints };
}
