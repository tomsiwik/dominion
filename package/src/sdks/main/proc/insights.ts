import { call, status } from "./core.ts";

export const insightsNative = {
	configure: (configuration: object) => status("insightsConfigure", configuration) === "ok",
	track: (name: string, properties: object) => call<boolean>("insightsTrack", { name, properties }),
	identify: (userId: string) => void call("insightsIdentify", { userId }),
	reset: () => void call("insightsReset"),
	setEnabled: (enabled: boolean) => void call("insightsSetEnabled", { enabled }),
	getInstallationId: () => call<string | null>("insightsGetInstallationId"),
	flush: () => void call("insightsFlush"),
};

export const installationNative = {
	configure: (configuration: object) => call<boolean>("installationConfigure", configuration),
	getId: () => call<string | null>("getInstallationId"),
};
