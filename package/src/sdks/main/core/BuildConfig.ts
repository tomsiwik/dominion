// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { readTextSync } from "cottontail:fs";
import { resolve } from "cottontail:path";
import { RESOURCES_FOLDER } from "./Paths.ts";

export type BuildConfigType = {
	mainProcess?: "cottontail";
	defaultRenderer: "native" | "cef";
	availableRenderers: ("native" | "cef")[];
	buildEnvironment?: RuntimeBuildChannel;
	chromiumFlags?: Record<string, string | boolean>;
	/** The updater authority is independent from the stable/canary build channel. */
	updateAuthority?: "direct" | "external" | "none";
	/** Distribution metadata for Insights; independent from the build channel. */
	distribution?: string;
	insights?: {
		appId: string;
		apiUrl?: string;
		/** Collection defaults off on every channel unless explicitly enabled. */
		enabled?: boolean;
	};
	/** Runtime channel read from the packaged Resources/version.json metadata. */
	channel: RuntimeBuildChannel;
	/** False for dev builds; true for stable and canary builds. */
	isPackaged: boolean;
	runtime?: {
		activateOnLaunch?: boolean;
		exitOnLastWindowClosed?: boolean;
		rpcTransport?: "websocket" | "native";
		[key: string]: unknown;
	};
};

export type RuntimeBuildChannel = "dev" | "canary" | "stable";

let buildConfig: BuildConfigType | null = null;

export function isPackagedBuildChannel(channel: unknown): boolean {
	return channel === "stable" || channel === "canary";
}

function withRuntimeMode(
	config: Omit<BuildConfigType, "channel" | "isPackaged">,
	channel: unknown,
): BuildConfigType {
	const resolvedChannel: RuntimeBuildChannel =
		channel === "stable" || channel === "canary" || channel === "dev"
			? channel
			: "dev";
	return {
		...config,
		buildEnvironment: resolvedChannel,
		channel: resolvedChannel,
		isPackaged: isPackagedBuildChannel(resolvedChannel),
	};
}

function fallbackBuildConfig(): BuildConfigType {
	return withRuntimeMode(
		{
			defaultRenderer: "native",
			availableRenderers: ["native"],
		},
		"dev",
	);
}

function read(name: string): any {
	return JSON.parse(readTextSync(resolve(RESOURCES_FOLDER, name)));
}

const BuildConfig = {
	/** The build configuration. Loads build.json once, then answers the same value. */
	get: async (): Promise<BuildConfigType> => BuildConfig.getSync(),

	getSync: (): BuildConfigType => {
		if (buildConfig) return buildConfig;
		try {
			const config = { defaultRenderer: "native", availableRenderers: ["native"], ...read("build.json") };
			let channel: unknown = "dev";
			try {
				channel = read("version.json").channel;
			} catch {
				// Missing runtime metadata is treated as a development build.
			}
			buildConfig = withRuntimeMode(config, channel);
		} catch {
			// Fallback for development tools or an incomplete bundle.
			buildConfig = fallbackBuildConfig();
		}
		return buildConfig;
	},

	/** The loaded configuration, or null before the first load. */
	getCached: (): BuildConfigType | null => buildConfig,
};

export { BuildConfig };
