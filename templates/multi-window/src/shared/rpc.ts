import type { RPCSchema } from "dominion/main";

/** What the main window may ask of the main process, and what it hears from it. */
export type MainWindowRPC = {
	bun: RPCSchema<{ requests: { openNote: { params: { text: string }; response: { count: number } } }; messages: {} }>;
	webview: RPCSchema<{ requests: {}; messages: { noteClosed: { count: number } } }>;
};

export type NoteRPC = {
	bun: RPCSchema<{ requests: { getText: { params: {}; response: { text: string } } }; messages: {} }>;
	webview: RPCSchema<{ requests: {}; messages: {} }>;
};
