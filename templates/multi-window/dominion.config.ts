import type { DominionConfig } from "dominion/config";

export default {
	app: { name: "Multi Window", identifier: "com.example.dominion-template", version: "0.1.0" },
	build: { main: "src/main/index.ts", views: { main: "src/view", note: "src/note" } },
} satisfies DominionConfig;
