import type { DominionConfig } from "dominion/config";

export default {
	app: { name: "React and Tailwind", identifier: "com.example.dominion-template", version: "0.1.0" },
	build: { main: "src/main/index.ts", views: { main: "src/view" } },
} satisfies DominionConfig;
