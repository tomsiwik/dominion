// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { describe, expect, test } from "../sdks/main/__tests__/expect.ts";
import { tagStep, type TagLife } from "./tagLife.ts";
import type { WebviewTagNavigation } from "./webviewTagNavigation.ts";

type Life = TagLife<number, WebviewTagNavigation>;

describe("webview tag navigation initialization", () => {
	test("does not replay navigation already captured by the initialization request", () => {
		let life: Life = tagStep({ at: "detached" }, { on: "navigate", navigation: { kind: "url", value: "https://initial.example" } });
		life = tagStep(tagStep(life, { on: "connect" }), { on: "navigate", navigation: { kind: "url", value: "https://initial.example" } });

		expect(tagStep(life, { on: "frame" })).toEqual({ at: "creating", pending: null });
	});

	test("replays the latest navigation requested while initialization is in flight", () => {
		let life: Life = { at: "creating", pending: null };
		life = tagStep(life, { on: "navigate", navigation: { kind: "url", value: "https://first.example" } });
		life = tagStep(life, { on: "navigate", navigation: { kind: "html", value: "<h1>latest</h1>" } });

		expect(life).toEqual({ at: "creating", pending: { kind: "html", value: "<h1>latest</h1>" } });
		expect(tagStep(life, { on: "created", view: 1 })).toEqual({ at: "live", view: 1 });
	});
});
