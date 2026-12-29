// createUI and what is around it, on our renderer's own layout with an in-memory system. The first test's owner checks are from Electrobun's
// uiLifecycle.fixture.ts (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { UI, cleanup, createUI, createUIView, createUIWindow, isUIAvailable, live, registerUIRoot, signal, type UIEvent, type UIRect } from "../entries/ui.ts";
import { jsx } from "../ui/jsx-runtime.ts";
import { GpuWindow } from "../core/GpuWindow.ts";
import { BrowserView } from "../core/BrowserView.ts";
import { WGPUView } from "../core/WGPUView.ts";
import events from "../events/eventEmitter.ts";
import { afterEach, beforeEach, describe, expect, test } from "./expect.ts";
import { call } from "../proc/core.ts";
import { handOn, turnAfter, type Turn } from "../ui/renderer.ts";

const later = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const makeView = (width = 400, height = 300) => new WGPUView({ windowId: 2, frame: { x: 0, y: 0, width, height }, autoResize: false } as any);

describe("UI", () => {
	const open: { destroy(): void }[] = [];
	beforeEach(() => later());
	afterEach(() => { for (const ui of open.splice(0)) ui.destroy(); });
	const make = (options = {}, view = makeView()) => {
		const ui = createUI(view, options);
		open.push(ui);
		return ui;
	};

	test("ends with its view or window, and unmounts what it shows", () => {
		let unmounts = 0;
		const app = () => { cleanup(() => { unmounts++; }); return "Hello"; };
		expect(isUIAvailable()).toBe(true);
		const view = makeView(), ui = new UI(view);
		const unmount = ui.render(app);
		const event = events.events.window.close({ id: 1 });
		events.emitEvent(event, 1);
		events.emitEvent(event);
		expect(view.isRemoved).toBe(false);
		expect(events.listenerCount("close-1")).toBe(0);
		view.remove();
		expect(unmounts).toBe(1);
		unmount();
		ui.destroy();
		expect(unmounts).toBe(1);

		const window = new GpuWindow({ frame: { width: 100, height: 100, x: 0, y: 0 } });
		const name = `close-${window.id}`, baseline = events.listenerCount(name);
		const explicit = new UI(window);
		expect(events.listenerCount(name)).toBe(baseline + 1);
		expect(() => new UI(window)).toThrow("already shows a UI");
		explicit.destroy();
		expect(events.listenerCount(name)).toBe(baseline);
		const automatic = new UI(window);
		expect(automatic.id > explicit.id).toBe(true);
		window.close();
		expect(() => new UI({ wgpuView: undefined } as any)).toThrow("no WGPU view");
	});

	test("lays out what a component renders, with its CSS", async () => {
		const [n, setN] = signal(1);
		const ui = make({ css: "body { margin: 0 } .box { width: 120px; height: 40px; margin-left: 7px } @media (max-width: 300px) { .box { height: 10px } }" });
		ui.render(() => jsx("div", { class: "box", children: ["n ", live(() => n())] }) as any);
		const box = ui.querySelector("div.box")!;
		expect(ui.body === ui.document.body).toBe(true);
		expect(box.getBoundingClientRect()).toEqual({ x: 7, y: 0, width: 120, height: 40, left: 7, top: 0, right: 127, bottom: 40 });
		expect(ui.accessibilityTree()).toEqual(["text|n 1||"]);
		setN(2);
		await ui.nextFrame();
		expect(ui.accessibilityTree()).toEqual(["text|n 2||"]);
		const sheet = ui.addStylesheet(".box { height: 90px }");
		await ui.nextFrame();
		expect(box.getBoundingClientRect().height).toBe(90);
		ui.removeStylesheet(sheet);
		await ui.nextFrame();
		expect(box.getBoundingClientRect().height).toBe(40);
	});

	test("nextFrame counts frames", async () => {
		const ui = make();
		const before = ui.frames;
		await ui.nextFrame();
		expect(ui.frames > before).toBe(true);
	});

	test("simulate clicks, scrolls, presses keys and types", async () => {
		const ui = make({ css: "body { margin: 0 } button { display: block; width: 100px; height: 30px } input { display: block; width: 100px; height: 20px } .far { height: 2000px }" });
		const seen: string[] = [];
		const note = (e: UIEvent) => seen.push(`${e.type} ${e.key || e.data || e.button}${e.shiftKey ? " shift" : ""}`);
		const [text, setText] = signal("");
		ui.render(() => jsx("div", { children: [
			jsx("button", { onClick: note, onKeyDown: note, children: "Go" }),
			jsx("input", { value: live(() => text()), onInput: (e: any) => { note(e); setText(e.target.value); } }),
			jsx("div", { class: "far" }),
		] }) as any);
		const button = ui.querySelector("button")!, input = ui.querySelector("input")!;
		await ui.simulate.click(button, { shift: true });
		await later();
		expect(seen).toEqual(["click 0 shift"]);
		await ui.simulate.key("a");
		expect(seen).toEqual(["click 0 shift", "keydown a"]);
		await ui.simulate.click(input);
		await ui.simulate.type("hey");
		await later();
		expect(input.value).toBe("hey");
		expect(text()).toBe("hey");
		expect(seen.at(-1)).toBe("input hey");
		const top = button.getBoundingClientRect().y;
		await ui.simulate.wheel(10, 100, 0, 50);
		expect(button.getBoundingClientRect().y).toBe(top - 50);
		button.addEventListener("mousemove", note as any);
		await ui.simulate.move(5, 55);
		expect(seen.at(-1)).toBe("input hey"); // The button is above the view now.
		await ui.simulate.wheel(10, 100, 0, -50);
		await ui.simulate.move(5, 5);
		await later();
		expect(seen.at(-1)).toBe("pointermove 0");
	});

	test("a cut takes a field's selected text to the clipboard, and a paste puts it back", async () => {
		const ui = make({ css: "body { margin: 0 } input { display: block; width: 100px; height: 20px }" });
		const seen: string[] = [];
		let refuse = false;
		ui.render(() => jsx("input", {
			onBeforeInput: (e: any) => { seen.push(`before ${JSON.stringify(e.data)}`); if (refuse) e.preventDefault(); },
			onInput: (e: any) => { seen.push(`input ${JSON.stringify(e.target.value)}`); },
		}) as any);
		const input = ui.querySelector("input")!;
		const press = async (key: string) => { await ui.simulate.key(key, { meta: true }); await later(5); await ui.nextFrame(); await later(); };
		await ui.simulate.click(input);
		await ui.simulate.type("hello");
		await later();
		seen.length = 0;
		// Nothing is on the clipboard yet (launcher/fake_pages.blood has one of its own), and nothing is selected.
		await press("v");
		await press("x");
		expect(input.value).toBe("hello");
		expect(seen).toEqual([]);
		await press("a");
		await press("x");
		expect(input.value).toBe("");
		expect(seen).toEqual(['before ""', 'input ""']);
		await press("v");
		expect(input.value).toBe("hello");
		await press("v");
		expect(input.value).toBe("hellohello");
		expect(seen.slice(2)).toEqual(['before "hello"', 'input "hello"', 'before "hello"', 'input "hellohello"']);
		// A page that refuses the change keeps its text, and the clipboard keeps what was cut before.
		refuse = true;
		await press("a");
		await press("x");
		await press("v");
		expect(input.value).toBe("hellohello");
	});

	test("setDark and the view's size reach media queries", async () => {
		const view = makeView();
		const ui = make({ dark: false, css: ".box { height: 40px } @media (prefers-color-scheme: dark) { .box { height: 50px } } @media (max-width: 300px) { .box { width: 11px } }" }, view);
		const box = ui.body.appendChild(ui.document.createElement("div"));
		box.className = "box";
		expect(box.getBoundingClientRect().height).toBe(40);
		ui.setDark(true);
		expect(box.getBoundingClientRect().height).toBe(50);
		view.setFrame(0, 0, 200, 300);
		await ui.nextFrame();
		expect(box.getBoundingClientRect().width).toBe(11);
	});

	test("anchor keeps a view over an element", async () => {
		const ui = make({ css: "body { margin: 0 } .a { height: 20px } .b { width: 50px; height: 60px }" });
		const a = ui.body.appendChild(ui.document.createElement("div")), b = ui.body.appendChild(ui.document.createElement("div"));
		a.className = "a"; b.className = "b";
		const view = makeView(10, 10), rects: UIRect[] = [], hidden: boolean[] = [];
		const stop = ui.anchor(b, view, { onFrame: (r) => rects.push(r) });
		const stopOwn = ui.anchor(b, { setFrame() {}, setHidden: (h) => hidden.push(h) });
		await ui.nextFrame();
		await later();
		expect(rects).toEqual([{ x: 0, y: 20, width: 50, height: 60, visible: true }]);
		expect(view.frame).toEqual({ x: 0, y: 20, width: 50, height: 60 });
		a.style.height = "35px";
		await ui.nextFrame();
		await later();
		expect(rects.at(-1)!.y).toBe(35);
		b.style.display = "none";
		await ui.nextFrame();
		await later();
		expect(rects.at(-1)!.visible).toBe(false);
		expect(hidden).toEqual([true]);
		b.style.display = "block";
		const page = new BrowserView({ windowId: 2, frame: { x: 0, y: 0, width: 5, height: 5 } } as any);
		const stopPage = ui.anchor(b, page);
		await ui.nextFrame();
		await later();
		expect(page.frame).toEqual({ x: 0, y: 35, width: 50, height: 60 });
		expect(hidden).toEqual([true, false]);
		stopPage();
		page.remove();
		stopOwn();
		stop();
		const count = rects.length;
		a.style.height = "1px";
		await ui.nextFrame();
		await later();
		expect(rects.length).toBe(count);
	});

	test("components adds Electrobun's stylesheet", async () => {
		const ui = make({ components: true });
		const button = ui.body.appendChild(ui.document.createElement("button"));
		button.className = "eb-btn";
		button.textContent = "OK";
		const plain = ui.body.appendChild(ui.document.createElement("button"));
		plain.textContent = "OK";
		expect(button.getBoundingClientRect().height > plain.getBoundingClientRect().height).toBe(true);
	});

	test("HTML, SVG and checked", async () => {
		const ui = make({ css: "body { margin: 0 }" });
		ui.body.innerHTML = "<p>one <b>two</b></p>";
		expect(ui.accessibilityTree()).toEqual(["text|one two||"]);
		const svg = ui.body.appendChild(ui.document.createElement("svg"));
		svg.setAttribute("width", "30");
		svg.setAttribute("height", "20");
		expect(svg.getBoundingClientRect().width).toBe(30);
		const check = ui.body.appendChild(ui.document.createElement("input"));
		check.setAttribute("type", "checkbox");
		expect(check.checked).toBe(false);
		await ui.simulate.click(check);
		expect(check.checked).toBe(true);
		// As in Electrobun, a click doesn't change the attribute that `checked = false` takes away.
		check.checked = true;
		check.checked = false;
		expect(check.checked).toBe(false);
	});

	test("pixel reads a colour, and refuses where only the compositor draws", async () => {
		const ui = make({ css: "body { margin: 0 } canvas { display: block; width: 50px; height: 50px } p { margin: 0; height: 20px }" });
		ui.body.appendChild(ui.document.createElement("canvas"));
		const p = ui.body.appendChild(ui.document.createElement("p"));
		expect(await ui.pixel(60, 60)).toEqual([10, 20, 30, 255]); // What launcher/fake_pages.blood answers. ui-core/macos/pixel_tests.blood has real ones.
		const refused = (x: number, y: number) => ui.pixel(x, y).then(() => "", (e) => e.message as string);
		expect(await refused(10, 10)).toContain("a canvas is there");
		p.style.filter = "blur(2px)";
		expect(await refused(60, 60)).toContain("a filter is there");
		expect(await refused(60, 90)).toBe("");
	});
});

test("createUIWindow opens a window with the app, and dispose closes both", async () => {
	const { window, ui, dispose } = createUIWindow({ title: "t", width: 320, height: 200, css: "body { margin: 0 }" }, () => jsx("main", { children: "Hi" }) as any);
	expect(window instanceof GpuWindow).toBe(true);
	expect(ui.querySelector("main")!.getBoundingClientRect().width).toBe(320);
	expect(ui.accessibilityTree()).toEqual(["text|Hi||"]);
	dispose();
	await later();
	expect(GpuWindow.getById(window.id)).toBeUndefined();
});

test("createUIView and registerUIRoot draw in a view, until it goes", async () => {
	let unmounts = 0;
	const app = () => { cleanup(() => { unmounts++; }); return "x"; };
	const own = createUIView(makeView(), { background: "#fff" }, app);
	expect(own.ui.accessibilityTree()).toEqual(["text|x||"]);
	own.dispose();
	expect(unmounts).toBe(1);

	const registration = registerUIRoot("test", {}, app);
	const tag = makeView(), other = makeView(), stays = makeView();
	call("fake.event", { type: "uiTagMount", name: "test", id: tag.id });
	call("fake.event", { type: "uiTagMount", name: "another", id: other.id });
	await later(5);
	expect(() => createUIView(tag)).toThrow("already shows a UI");
	createUIView(other).dispose();
	tag.remove();
	expect(unmounts).toBe(2);
	call("fake.event", { type: "uiTagMount", name: "test", id: stays.id });
	await later(5);
	registration.dispose();
	expect(unmounts).toBe(3);
	createUIView(stays).dispose();
});

test("registerUIRoot mounts in a view a page's tag made, until the page removes it", async () => {
	let unmounts = 0;
	const app = () => { cleanup(() => { unmounts++; }); return "x"; };
	const registration = registerUIRoot("panel", {}, app);
	// As core makes it for a tag: no WGPUView object knows this view yet.
	const frame = { x: 0, y: 0, width: 400, height: 300 };
	const id = call<number>("createWGPUView", { windowId: 2, ...frame, autoResize: false, startTransparent: false, startPassthrough: false });
	expect(WGPUView.getById(id)).toBeUndefined();
	call("fake.event", { type: "uiTagMount", name: "panel", id });
	await later(5);
	const view = WGPUView.getById(id)!;
	expect(view !== undefined).toBe(true);
	expect(() => createUIView(view)).toThrow("already shows a UI");
	// The page takes its tag away, and core removes the view without a word.
	call("removeWGPUView", { id });
	await later(600);
	expect(unmounts).toBe(1);
	expect(view.isRemoved).toBe(true);
	expect(WGPUView.getById(id)).toBeUndefined();
	// A tag that is gone before its message is heard mounts nothing.
	call("fake.event", { type: "uiTagMount", name: "panel", id });
	await later(5);
	expect(WGPUView.getById(id)).toBeUndefined();
	registration.dispose();
	expect(unmounts).toBe(1);
});

test("input waits for a page's answer, as often as the page has to answer", async () => {
	const host = { resume: () => false }, free: Turn = { at: "free" }, waiting: Turn = { at: "waiting", host };
	expect(turnAfter(free, { on: "waits", host })).toEqual(waiting);
	expect(turnAfter(waiting, { on: "answered", waits: true })).toBe(waiting);
	expect(turnAfter(waiting, { on: "answered", waits: false })).toEqual(free);
	// What doesn't belong changes nothing: nobody answers who wasn't asked, and nobody else is waited for meanwhile.
	expect(turnAfter(free, { on: "answered", waits: true })).toBe(free);
	expect(turnAfter(free, { on: "answered", waits: false })).toBe(free);
	expect(turnAfter(waiting, { on: "waits", host: { resume: () => true } })).toBe(waiting);

	// A cut: the page hears `cut`, then `beforeinput`, and only then the text goes. Input that came meanwhile is taken after that.
	const seen: string[] = [];
	const queue: ("cut" | "key")[] = ["key", "cut", "key"];
	let left = 0;
	const page = { resume: () => { seen.push(left === 2 ? "beforeinput" : "erase"); return --left > 0; } };
	const take = () => {
		const next = queue.shift();
		if (!next) return null;
		seen.push(next);
		if (next === "key") return undefined;
		left = 2;
		return page;
	};
	handOn(take);
	expect(seen).toEqual(["key", "cut"]);
	handOn(take); // Core says again that there is input.
	expect(seen).toEqual(["key", "cut"]);
	await later();
	expect(seen).toEqual(["key", "cut", "beforeinput", "erase", "key"]);
});
