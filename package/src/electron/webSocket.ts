import { complete } from "./base.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";

type Protocols = string | string[];
const Native = globalThis.WebSocket;

/** Cottontail's. Electron hands over binary messages as Buffers, which Dominion doesn't have, so they are ArrayBuffers unless the app asks for Blobs. */
export class WebSocket extends Native {
	constructor(url: string, options: Protocols | { protocols?: Protocols } = []) {
		const plain = typeof options === "string" || Array.isArray(options);
		if (!plain) refuseOptions("new WebSocket", options, ["headers", "origin", "partition", "session", "useSessionCookies"]);
		super(url, plain ? options : options.protocols ?? []);
		super.binaryType = "arraybuffer";
	}
	override get binaryType(): BinaryType { return super.binaryType; }
	override set binaryType(v: BinaryType) {
		if ((v as string) === "nodebuffer") unsupported("WebSocket.binaryType = 'nodebuffer'");
		super.binaryType = v;
	}
}
complete(WebSocket, "WebSocket", ["open", "message", "error", "close"], true);
