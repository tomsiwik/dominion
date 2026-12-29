import type { DominionConfig } from "dominion/config";

export default {
	app: { name: "TanStack Start", identifier: "com.example.dominion-template", version: "0.1.0" },
	// TanStack Start builds dist/client for the pages and dist/server, which answers them from the main process: app://main/
	build: { main: "src/main/index.ts", views: { main: { root: ".", output: "dist/client", server: "dist/server/server.js" } } },
} satisfies DominionConfig;
