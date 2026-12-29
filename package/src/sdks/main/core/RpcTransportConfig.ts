// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { existsSync, readTextSync } from "cottontail:fs";
import { resolve } from "cottontail:path";
import { rpcTransportFromBuildConfig, type RpcTransport } from "../../../shared/rpcTransport.ts";
import { RESOURCES_FOLDER } from "./Paths.ts";

/** Read separately from BuildConfig's permissive fallback: a malformed
 * configuration must not silently open a listener in a native-IPC app. */
export function readRpcTransport(path = resolve(RESOURCES_FOLDER, "build.json")): RpcTransport {
	return existsSync(path) ? rpcTransportFromBuildConfig(JSON.parse(readTextSync(path))) : "websocket";
}
