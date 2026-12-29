import type { UpdaterConfiguration, UpdaterEvents, UpdaterNative, UpdaterResponse, UpdaterState } from "../core/UpdaterClient.ts";
import { resourcesDir } from "./bundle.ts";
import { call, status } from "./core.ts";

export const updaterConfiguration = (): UpdaterConfiguration => ({ schemaVersion: 1, resourcesDir: resourcesDir() });

export const updaterNative: UpdaterNative = {
	configure: (configuration) => status("updaterConfigure", configuration) === "ok",
	request: (request) => call<UpdaterResponse>("updaterRequest", request),
	getState: () => call<UpdaterState>("updaterGetState"),
	getEvents: (afterSequence, limit) => call<UpdaterEvents>("updaterGetEvents", { afterSequence, limit }),
};
