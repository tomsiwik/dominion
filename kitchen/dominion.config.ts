import type { DominionConfig } from "dominion/config";

export default {
	app: {
		name: "Kitchen",
		identifier: "dev.dominion.kitchen",
		version: "0.1.0",
		urlSchemes: ["dominion-kitchen"],
		fileAssociations: [{ name: "Kitchen Note", ext: ["kitchennote"], role: "Viewer" }],
	},
	build: {
		main: "src/main/index.ts",
		views: { main: "src/view" },
		sidecars: { echo: { source: "sidecars/echo.sh", allowArgs: true, env: ["GREETING"] } },
	},
} satisfies DominionConfig;
