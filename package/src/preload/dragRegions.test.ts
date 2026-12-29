// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { describe, expect, test } from "../sdks/main/__tests__/expect.ts";
import {
	DRAG_REGION_COMPATIBILITY_CSS,
	isAppRegionDragTarget,
	registerDragRegionListeners,
	rewriteAppRegionDeclarations,
	scanStylesheetSources,
	sourceMirror,
	sourceStep,
	type SourceEvent,
	type SourceState,
} from "./dragRegions.ts";

class TestElement {
	parentElement: TestElement | null;
	readonly classList: { contains: (name: string) => boolean };
	readonly computed: Record<string, string>;
	private readonly inlineStyle: string | null;

	constructor(options: {
		parent?: TestElement;
		classes?: string[];
		computed?: Record<string, string>;
		style?: string;
	} = {}) {
		this.parentElement = options.parent ?? null;
		const classes = new Set(options.classes ?? []);
		this.classList = { contains: (name) => classes.has(name) };
		this.computed = options.computed ?? {};
		this.inlineStyle = options.style ?? null;
	}

	getAttribute(name: string): string | null {
		return name === "style" ? this.inlineStyle : null;
	}
}

const readComputedStyle = (element: Element) => ({
	getPropertyValue: (propertyName: string) =>
		(element as unknown as TestElement).computed[propertyName] ?? "",
});

function asEventTarget(element: TestElement): EventTarget {
	return element as unknown as EventTarget;
}

describe("drag-region stylesheet mirroring", () => {
	test("maps legacy drag classes onto native app-region CSS", () => {
		expect(DRAG_REGION_COMPATIBILITY_CSS).toContain(
			".electrobun-webkit-app-region-drag",
		);
		expect(DRAG_REGION_COMPATIBILITY_CSS).toContain(
			"-webkit-app-region: drag",
		);
		expect(DRAG_REGION_COMPATIBILITY_CSS).toContain(
			"-webkit-app-region: no-drag",
		);
	});

	test("rewrites stylesheet declarations without touching comments, strings, or selectors", () => {
		const source = `
/* .ignored { -webkit-app-region: drag; } */
[data-value="app-region: drag"] { content: "-webkit-app-region: drag"; }
@media (min-width: 1px) {
  .drag-overlay { background: rgba(255, 255, 255, 0); -webkit-app-region: drag !important; }
  .controls { app-region: no-drag; }
}`;
		const rewritten = rewriteAppRegionDeclarations(source);

		expect(rewritten).toContain("/* .ignored { -webkit-app-region: drag; } */");
		expect(rewritten).toContain('content: "-webkit-app-region: drag"');
		expect(rewritten).toContain("--electrobun-app-region: drag !important");
		expect(rewritten).toContain("--electrobun-app-region: no-drag");
		expect(rewritten).toContain("background: rgba(255, 255, 255, 0)");
	});
});

describe("drag-region DOM targeting", () => {
	test("recognizes a stylesheet-declared transparent drag region", () => {
		const target = new TestElement({
			computed: { "--electrobun-app-region": "drag" },
		});

		expect(isAppRegionDragTarget(asEventTarget(target), readComputedStyle)).toBe(
			true,
		);
	});

	test("a stylesheet no-drag descendant overrides a drag ancestor", () => {
		const dragParent = new TestElement({
			computed: { "--electrobun-app-region": "drag" },
		});
		const noDragChild = new TestElement({
			parent: dragParent,
			computed: { "--electrobun-app-region": "no-drag" },
		});

		expect(
			isAppRegionDragTarget(asEventTarget(noDragChild), readComputedStyle),
		).toBe(false);
	});

	test("retains class and inline-style behavior", () => {
		const classTarget = new TestElement({
			classes: ["electrobun-webkit-app-region-drag"],
		});
		const inlineTarget = new TestElement({
			computed: { "--electrobun-app-region": "no-drag" },
			style: "color: red; -webkit-app-region: drag",
		});
		const excludedChild = new TestElement({
			parent: classTarget,
			classes: ["electrobun-webkit-app-region-no-drag"],
		});

		expect(
			isAppRegionDragTarget(asEventTarget(classTarget), readComputedStyle),
		).toBe(true);
		expect(
			isAppRegionDragTarget(asEventTarget(inlineTarget), readComputedStyle),
		).toBe(true);
		expect(
			isAppRegionDragTarget(asEventTarget(excludedChild), readComputedStyle),
		).toBe(false);
	});

	test("preload listeners send move messages only for drag targets", () => {
		const listeners = new Map<string, (event: { target: EventTarget; button: number }) => void>();
		const targetDocument = {
			addEventListener(
				type: string,
				listener: (event: { target: EventTarget; button: number }) => void,
			) {
				listeners.set(type, listener);
			},
		} as unknown as Document;
		const messages: Array<{ type: string; payload: unknown }> = [];
		const dragTarget = new TestElement({
			computed: { "--electrobun-app-region": "drag" },
		});
		const noDragTarget = new TestElement();

		registerDragRegionListeners(
			targetDocument,
			() => 42,
			(type, payload) => messages.push({ type, payload }),
			readComputedStyle,
		);
		listeners.get("mousedown")?.({ target: asEventTarget(dragTarget), button: 2 });
		listeners.get("mouseup")?.({ target: asEventTarget(dragTarget), button: 2 });
		listeners.get("mousedown")?.({ target: asEventTarget(dragTarget), button: 0 });
		// A drag can end over an unrelated control or outside the drag region.
		listeners.get("mouseup")?.({ target: asEventTarget(noDragTarget), button: 0 });
		listeners.get("mouseup")?.({ target: asEventTarget(dragTarget), button: 0 });
		listeners.get("mousedown")?.({ target: asEventTarget(noDragTarget), button: 0 });

		expect(messages).toEqual([
			{ type: "startWindowMove", payload: { id: 42 } },
			{ type: "stopWindowMove", payload: { id: 42 } },
		]);
	});

	test("drag requests identify the mouse-down and clear capture after missed releases", () => {
		type Input = { target: EventTarget; button: number; timeStamp: number; detail: number };
		const listeners = new Map<string, (event: Input) => void>();
		let blur = () => {};
		const timeOrigin = 1_790_000_000_000;
		const targetDocument = {
			defaultView: {
				performance: { timeOrigin },
				addEventListener(type: string, listener: () => void) {
					if (type === "blur") blur = listener;
				},
			},
			addEventListener(type: string, listener: (event: Input) => void) {
				listeners.set(type, listener);
			},
		} as unknown as Document;
		const messages: Array<{ type: string; payload: unknown }> = [];
		const drag = asEventTarget(new TestElement({ computed: { "--electrobun-app-region": "drag" } }));
		const control = asEventTarget(new TestElement());
		registerDragRegionListeners(targetDocument, () => 17,
			(type, payload) => messages.push({ type, payload }), readComputedStyle);
		const down = (target: EventTarget, timeStamp = 25.5, detail = 2) => {
			listeners.get("mousedown")?.({ target, button: 0, timeStamp, detail });
		};
		const up = () => listeners.get("mouseup")?.({ target: control, button: 0, timeStamp: 30, detail: 2 });

		down(drag);
		expect(messages[0]).toEqual({
			type: "startWindowMove", payload: { id: 17, mouseDownTimestamp: timeOrigin + 25.5, clickCount: 2 },
		});
		// Native dragging may consume release. A later ordinary control click
		// must not send a stale stop for a different gesture.
		down(control);
		up();
		expect(messages).toHaveLength(1);
		down(drag, 100, 1);
		blur();
		up();
		expect(messages).toHaveLength(3);
		expect(messages[2]).toEqual({ type: "stopWindowMove", payload: { id: 17 } });

		for (const [timeStamp, detail] of [[NaN, 1], [Infinity, 1], [-1, 1], [10, 0], [10, 1.5], [10, 2 ** 32]]) {
			down(drag, timeStamp, detail);
			expect(messages.at(-1)).toEqual({ type: "startWindowMove", payload: { id: 17 } });
		}
	});
});

describe("drag-region stylesheet sources", () => {
	/** A page with the given sources, and the mirrors that are in it now. */
	function page(sources: any[]) {
		const mirrors: any[] = [];
		const rule = {
			cssText: ".bar { --electrobun-app-region: drag; }",
			style: { length: 1, item: () => "--electrobun-app-region", getPropertyValue: () => "drag", removeProperty() {} },
		};
		const createElement = () => {
			const mirror: any = { media: "", textContent: "", setAttribute() {}, sheet: { cssRules: [rule], deleteRule() {} } };
			mirror.remove = () => void mirrors.splice(mirrors.indexOf(mirror), 1);
			return mirror;
		};
		const parentNode = { insertBefore: (mirror: any) => void mirrors.push(mirror) };
		const document = { createElement, querySelectorAll: () => sources.filter((source) => source.isConnected) };
		const style = (cssText: string) => ({
			tagName: "STYLE", textContent: cssText, media: "", nonce: "", isConnected: true, sheet: null, nextSibling: null,
			parentNode, ownerDocument: document, hasAttribute: () => false,
		});
		return { document, mirrors, style };
	}
	function scanIn(document: unknown) {
		const had = (globalThis as any).document;
		(globalThis as any).document = document;
		try { scanStylesheetSources(); } finally { (globalThis as any).document = had; }
	}

	test("a source goes from one named state to the next, and nowhere else", () => {
		type State = SourceState<string> | undefined;
		const old = { at: "mirrored", signature: "a", mirror: "A" } as const;
		const states: State[] = [
			undefined, { at: "plain", signature: "a" }, old,
			{ at: "loading", signature: "b", was: undefined }, { at: "loading", signature: "b", was: old },
		];
		const events: SourceEvent<string>[] = [
			{ on: "read", signature: "a", mirror: "A2" }, { on: "read", signature: "c", mirror: null },
			{ on: "load", signature: "a" }, { on: "load", signature: "b" }, { on: "load", signature: "c" },
			{ on: "loaded", signature: "b", mirror: "B" }, { on: "loaded", signature: "c", mirror: "C" },
			{ on: "dropped", signature: "b" }, { on: "dropped", signature: "c" }, { on: "gone" },
		];
		const show = (state: State): string => !state ? "none" : state.at === "plain" ? `plain(${state.signature})`
			: state.at === "mirrored" ? `mirrored(${state.signature},${state.mirror})` : `loading(${state.signature},${show(state.was)})`;
		const legal: string[] = [];
		for (const was of states) for (const event of events) {
			const next = sourceStep(was, event);
			const word = `${event.on} ${"signature" in event ? event.signature : ""}`.trim();
			if (next !== was) legal.push(`${show(was)} + ${word} -> ${show(next)}`);
		}
		expect(legal).toEqual([
			"none + read a -> mirrored(a,A2)",
			"none + read c -> plain(c)",
			"none + load a -> loading(a,none)",
			"none + load b -> loading(b,none)",
			"none + load c -> loading(c,none)",
			"plain(a) + read c -> plain(c)",
			"plain(a) + load b -> loading(b,plain(a))",
			"plain(a) + load c -> loading(c,plain(a))",
			"plain(a) + gone -> none",
			"mirrored(a,A) + read c -> plain(c)",
			"mirrored(a,A) + load b -> loading(b,mirrored(a,A))",
			"mirrored(a,A) + load c -> loading(c,mirrored(a,A))",
			"mirrored(a,A) + gone -> none",
			"loading(b,none) + load a -> loading(a,none)",
			"loading(b,none) + load c -> loading(c,none)",
			"loading(b,none) + loaded b -> mirrored(b,B)",
			"loading(b,none) + dropped b -> none",
			"loading(b,none) + gone -> none",
			"loading(b,mirrored(a,A)) + load a -> mirrored(a,A)",
			"loading(b,mirrored(a,A)) + load c -> loading(c,mirrored(a,A))",
			"loading(b,mirrored(a,A)) + loaded b -> mirrored(b,B)",
			"loading(b,mirrored(a,A)) + dropped b -> mirrored(a,A)",
			"loading(b,mirrored(a,A)) + gone -> none",
		]);
		// The mirror of the last address stays in the page until the new one is read.
		expect([sourceMirror(undefined), sourceMirror(old), sourceMirror({ at: "loading", signature: "b", was: old }), sourceMirror({ at: "plain", signature: "a" })])
			.toEqual([null, "A", "A", null]);
	});

	test("a stylesheet taken out of the page and put back has its mirror again", () => {
		const sources: any[] = [];
		const { document, mirrors, style } = page(sources);
		const source = style(".bar { -webkit-app-region: drag; }");
		sources.push(source);
		scanIn(document);
		expect(mirrors).toHaveLength(1);
		scanIn(document);
		expect(mirrors).toHaveLength(1);
		source.isConnected = false;
		scanIn(document);
		expect(mirrors).toHaveLength(0);
		source.isConnected = true;
		scanIn(document);
		expect(mirrors).toHaveLength(1);
		// New text replaces the mirror, and text without a region leaves none.
		source.textContent = ".bar { app-region: no-drag; }";
		const first = mirrors[0];
		scanIn(document);
		expect([mirrors.length, mirrors[0] === first]).toEqual([1, false]);
		source.textContent = ".bar { color: red; }";
		scanIn(document);
		expect(mirrors).toHaveLength(0);
	});
});
