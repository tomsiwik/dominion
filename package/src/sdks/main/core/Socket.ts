// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { call } from "../proc/core.ts";

export const removeSocketForWebview = (webviewId: number): void => {
	call("clearWebviewHostTransport", { id: webviewId });
};

// Will return true if message was sent over the core-owned websocket transport.
// False means the caller should fall back to the native bridge / evaluateJS path.
export const sendMessageToWebviewViaSocket = (webviewId: number, message: unknown, serialized = false): boolean => {
	try {
		const messageJson = serialized ? message as string : JSON.stringify(message);
		return call<boolean>("sendHostMessageToWebviewViaTransport", { id: webviewId, messageJson });
	} catch (error) {
		console.error("Error sending message to webview via host transport:", error);
		return false;
	}
};
