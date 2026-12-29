import type { RPCSchema } from "dominion/main";

export type Listed = { id: string; area: string; name: string; steps: string };
export type Result = { ok: boolean; text: string };

export type KitchenRPC = {
	bun: RPCSchema<{ requests: { list: { params: {}; response: Listed[] }; run: { params: { id: string }; response: Result } }; messages: {} }>;
	webview: RPCSchema<{ requests: { add: { params: { a: number; b: number }; response: number } }; messages: {} }>;
};
