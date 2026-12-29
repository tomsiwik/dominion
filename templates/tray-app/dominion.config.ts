import type { DominionConfig } from "dominion/config";

export default {
	app: { name: "Tray App", identifier: "com.example.dominion-template", version: "0.1.0" },
	build: { main: "src/main/index.ts", views: { main: "src/view" } },
	runtime: { exitOnLastWindowClosed: false },
} satisfies DominionConfig;
