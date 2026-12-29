// UIDocument and UINode on a backend that only records. The part from "one native subscription" on is from Electrobun's
// uiLifecycle.fixture.ts (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { For, Fragment, Match, Portal, Show, Switch, UIDocument, UINode, batch, cleanup, inert, live, memo, signal, store, type UIEvent, type UIRect } from "../entries/ui.ts";
import { jsx } from "../ui/jsx-runtime.ts";
import { render } from "../../../browser/ui/dom.ts";
import { RecordingBackend } from "../ui/backend.ts";
import { documentAfter } from "../ui/document.ts";
import { beforeEach, describe, expect, spyOn, test } from "./expect.ts";

function make() {
	const backend = new RecordingBackend();
	return { backend, doc: new UIDocument(7, backend) };
}
const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe("UIDocument", () => {
	test("sends one batch per microtask, in order", async () => {
		const { backend, doc } = make();
		expect(doc.ui).toBe(7);
		expect(doc.body === doc.documentElement).toBe(true);
		expect(doc.body.id).toBe(1);
		const div = doc.createElement("DIV"), text = doc.createTextNode("hé 😀"), mark = doc.createComment("x");
		div.appendChild(text);
		div.insertBefore(mark, text);
		doc.body.appendChild(div);
		expect(backend.batches).toBe(0);
		await tick();
		expect(backend.batches).toBe(1);
		expect(backend.take()).toEqual([
			{ op: "createElement", id: 2, tag: "DIV" },
			{ op: "createText", id: 3, text: "hé 😀" },
			{ op: "createComment", id: 4 },
			{ op: "insertBefore", parent: 2, id: 3, before: 0 },
			{ op: "insertBefore", parent: 2, id: 4, before: 3 },
			{ op: "insertBefore", parent: 1, id: 2, before: 0 },
		]);
		text.data = "b";
		doc.flush();
		expect(backend.take()).toEqual([{ op: "setText", id: 3, text: "b" }]);
		doc.flush();
		expect(backend.batches).toBe(2);
	});

	test("cmd and buf write a command by hand, and the buffer grows", () => {
		const { backend, doc } = make();
		doc.cmd(8).u32(9);
		doc.buf.str("é".repeat(100_000));
		doc.flush();
		expect(doc.buf.len).toBe(0);
		expect(backend.take()).toEqual([{ op: "setText", id: 9, text: "é".repeat(100_000) }]);
	});

	test("reads values, checks and rects after sending what is waiting", () => {
		const { backend, doc } = make();
		const input = doc.body.appendChild(doc.createElement("input"));
		backend.values.set(input.id, "typed");
		backend.checks.set(input.id, true);
		backend.rects.set(input.id, { x: 1, y: 2, width: 30, height: 40 });
		expect(doc.readValue(input)).toBe("typed");
		expect(backend.commands.length).toBe(2);
		expect(input.value).toBe("typed");
		expect(doc.readChecked(input)).toBe(true);
		expect(input.checked).toBe(true);
		expect(doc.rectOf(input)).toEqual({ x: 1, y: 2, width: 30, height: 40, left: 1, top: 2, right: 31, bottom: 42 });
		expect(input.getBoundingClientRect().right).toBe(31);
		doc.scrollIntoView(input);
		input.scrollIntoView();
		doc.appendHtml(input, "<b>x</b>");
		expect(backend.calls).toEqual([["scrollIntoView", input.id], ["scrollIntoView", input.id], ["appendHtml", input.id, "<b>x</b>"]]);
	});

	test("listen and unlisten subscribe once for mouse and pointer names", () => {
		const { backend, doc } = make();
		const el = doc.createElement("div");
		doc.flush();
		backend.take();
		doc.listen(el, "mousedown");
		doc.unlisten(el, "pointerdown", []);
		doc.listen(el, "no-such-event");
		doc.flush();
		expect(backend.take()).toEqual([{ op: "listen", id: el.id, type: "pointerdown" }, { op: "unlisten", id: el.id, type: "pointerdown" }]);
	});

	test("pump delivers events up the tree until one stops them", () => {
		const { backend, doc } = make();
		const outer = doc.body.appendChild(doc.createElement("div")), inner = outer.appendChild(doc.createElement("button"));
		const seen: string[] = [];
		let event: UIEvent | undefined;
		inner.addEventListener("click", (e) => { seen.push("inner"); event = e; if (e.detail === 2) e.stopPropagation(); });
		outer.addEventListener("click", { handleEvent: (e: UIEvent) => { seen.push(`outer ${e.target === inner} ${e.currentTarget === outer}`); } });
		const click = (serial: number, detail: number) => {
			for (const current of [inner.id, outer.id]) backend.emit("click", current, { serial, target: inner.id, detail, x: 5, y: 6, button: 1, modifiers: 9 });
			doc.pump();
		};
		click(1, 1);
		expect(seen).toEqual(["inner", "outer true true"]);
		expect([event!.clientX, event!.clientY, event!.button, event!.shiftKey, event!.ctrlKey, event!.altKey, event!.metaKey]).toEqual([5, 6, 1, true, false, false, true]);
		event!.preventDefault();
		expect(event!.defaultPrevented).toBe(true);
		click(2, 2);
		expect(seen).toEqual(["inner", "outer true true", "inner"]);
	});

	test("a listener that throws doesn't stop the others", () => {
		const { backend, doc } = make();
		const el = doc.body.appendChild(doc.createElement("div"));
		let after = 0;
		el.addEventListener("mousedown", () => { throw new Error("on purpose"); });
		el.addEventListener("mousedown", () => { after++; });
		const log = spyOn(console, "error").mockImplementation(() => {});
		try {
			backend.emit("pointerdown", el.id);
			doc.pump();
			expect(log).toHaveBeenCalled();
		} finally { log.mockRestore(); }
		expect(after).toBe(1);
	});

	test("onHandler hears what a template calls", () => {
		const { backend, doc } = make();
		const heard: unknown[] = [];
		doc.onHandler = (name, args) => heard.push(name, args);
		backend.queue.push({ kind: "handler", name: "save", args: [1, "a"] });
		doc.pump();
		expect(heard).toEqual(["save", [1, "a"]]);
	});

	test("watchRect reports to every watcher until the last one stops", () => {
		const { backend, doc } = make();
		const el = doc.body.appendChild(doc.createElement("div"));
		expect(() => doc.watchRect(el, () => {})).toThrow("not in the document");
		backend.rects.set(el.id, { x: 0, y: 0, width: 1, height: 1 });
		const a: UIRect[] = [], b: UIRect[] = [];
		const stopA = doc.watchRect(el, (r) => a.push(r)), stopB = doc.watchRect(el, (r) => b.push(r));
		const rect = { x: 1, y: 2, width: 3, height: 4, visible: true };
		backend.queue.push({ kind: "rect", id: el.id, rect });
		doc.pump();
		stopA();
		expect(backend.watched.has(el.id)).toBe(true);
		backend.queue.push({ kind: "rect", id: el.id, rect });
		doc.pump();
		stopB();
		stopB();
		expect(backend.watched.has(el.id)).toBe(false);
		expect(a).toEqual([rect]);
		expect(b).toEqual([rect, rect]);
	});

	test("dispose sends the rest, then nothing more", () => {
		const { backend, doc } = make();
		const el = doc.createElement("div");
		let heard = 0;
		el.addEventListener("click", () => { heard++; });
		doc.dispose();
		expect(backend.take().map((c) => c.op)).toEqual(["createElement", "listen"]);
		el.setAttribute("a", "b");
		doc.flush();
		backend.emit("click", el.id);
		doc.pump();
		expect(backend.take()).toEqual([]);
		expect(heard).toBe(0);
	});

	test("commands written after the end go nowhere, and don't pile up", async () => {
		const { backend, doc } = make();
		const div = doc.createElement("div");
		doc.dispose();
		const batches = backend.batches;
		for (let i = 0; i < 100; i++) div.setAttribute("title", "a long enough text to count");
		await tick();
		expect(backend.batches).toBe(batches);
		expect(doc.buf.len < 100).toBe(true);
	});

	test("the commands' state goes from one name to the next, and the end is the end", () => {
		expect(documentAfter("idle", "write")).toBe("scheduled");
		expect(documentAfter("scheduled", "write")).toBe("scheduled");
		expect(documentAfter("scheduled", "flush")).toBe("idle");
		expect(documentAfter("idle", "flush")).toBe("idle");
		expect(documentAfter("idle", "dispose")).toBe("disposed");
		expect(documentAfter("scheduled", "dispose")).toBe("disposed");
		for (const event of ["write", "flush", "dispose"] as const) expect(documentAfter("disposed", event)).toBe("disposed");
	});
});

describe("UINode", () => {
	test("keeps the tree", () => {
		const { doc } = make();
		const list = doc.createElement("ul"), a = doc.createElement("li"), b = doc.createElement("li"), c = doc.createElement("li");
		expect(list instanceof UINode).toBe(true);
		list.appendChild(a);
		list.appendChild(c);
		list.insertBefore(b, c);
		expect(list.childNodes.map((n) => n.id)).toEqual([a.id, b.id, c.id]);
		expect(list.firstChild === a && list.lastChild === c && a.nextSibling === b && c.previousSibling === b).toBe(true);
		expect(b.parentNode === list && b.parentElement === list && b.ownerDocument === doc).toBe(true);
		expect(list.isConnected).toBe(false);
		doc.body.appendChild(list);
		expect(b.isConnected).toBe(true);
		const d = doc.createElement("li");
		b.replaceWith(d);
		expect(list.childNodes.map((n) => n.id)).toEqual([a.id, d.id, c.id]);
		a.remove();
		expect(list.removeChild(c) === c).toBe(true);
		expect(list.childNodes.length).toBe(1);
		list.unlink(d);
		expect(list.firstChild).toBeNull();
		doc.attached(d);
		expect(d.parentNode).toBeNull();
	});

	test("names, attributes and classes", () => {
		const { backend, doc } = make();
		const el = doc.createElement("Button"), svg = doc.createElementNS("http://www.w3.org/2000/svg", "path");
		expect([el.tagName, el.localName, el.nodeType, el.namespaceURI]).toEqual(["BUTTON", "button", 1, null]);
		expect(svg.namespaceURI).toBe("http://www.w3.org/2000/svg");
		doc.flush();
		backend.take();
		el.setAttribute("ID", "go");
		expect(el.id_).toBe("go");
		expect([el.getAttribute("id"), el.hasAttribute("id"), el.getAttribute("none")]).toEqual(["go", true, null]);
		el.removeAttribute("id");
		el.removeAttribute("id");
		expect(el.toggleAttribute("open")).toBe(true);
		expect(el.toggleAttribute("open")).toBe(false);
		doc.flush();
		expect(backend.take()).toEqual([
			{ op: "setAttribute", id: el.id, name: "id", value: "go" },
			{ op: "removeAttribute", id: el.id, name: "id" },
			{ op: "setAttribute", id: el.id, name: "open", value: "" },
			{ op: "removeAttribute", id: el.id, name: "open" },
		]);
		el.className = "a b";
		el.classList.add("c");
		el.classList.remove("a");
		expect(el.classList.toggle("d")).toBe(true);
		expect(el.classList.contains("d")).toBe(true);
		expect(el.className).toBe("b c d");
		el.className = "";
		expect(el.hasAttribute("class")).toBe(false);
	});

	test("style, form state, text and focus", () => {
		const { backend, doc } = make();
		const el = doc.body.appendChild(doc.createElement("input"));
		doc.flush();
		backend.take();
		el.style.backgroundColor = "red";
		el.style.setProperty("--gap", "4px");
		expect([el.style.backgroundColor, el.style.getPropertyValue("background-color"), el.style.cssText]).toEqual(["red", "red", "background-color: red; --gap: 4px"]);
		el.style.removeProperty("--gap");
		el.checked = true;
		el.selected = true;
		el.disabled = true;
		expect([el.selected, el.disabled]).toEqual([true, true]);
		el.value = "v";
		el.focus();
		el.blur();
		doc.flush();
		expect(backend.take()).toEqual([
			{ op: "setStyle", id: el.id, name: "background-color", value: "red" },
			{ op: "setStyle", id: el.id, name: "--gap", value: "4px" },
			{ op: "setStyle", id: el.id, name: "--gap", value: "" },
			{ op: "setAttribute", id: el.id, name: "checked", value: "" },
			{ op: "setAttribute", id: el.id, name: "selected", value: "" },
			{ op: "setAttribute", id: el.id, name: "disabled", value: "" },
			{ op: "setValue", id: el.id, value: "v" },
			{ op: "focus", id: el.id },
			{ op: "focus", id: 0 },
		]);
		const option = doc.createElement("option");
		option.textContent = "One";
		expect([option.textContent, option.value]).toEqual(["One", "One"]);
		option.value = "1";
		expect(option.value).toBe("1");
		option.innerHTML = "<i>x</i>";
		expect(option.firstChild).toBeNull();
		expect(backend.calls).toEqual([["appendHtml", option.id, "<i>x</i>"]]);
	});

	test("one native subscription, and no stale input values", () => {
		const { doc } = make();
		const listening = (doc as unknown as { listening: Map<number, WeakRef<object>> }).listening;
		const panel = doc.body.appendChild(doc.createElement("div"));
		const input = panel.appendChild(doc.createElement("input"));
		const noop = () => {};
		input.addEventListener("input", noop);
		input.value = "example";
		expect(doc.valueCache.size).toBe(1);
		doc.flush();
		const listener = { handleEvent: noop };
		input.addEventListener("mousedown", listener);
		input.addEventListener("pointerdown", noop);
		input.removeEventListener("mousedown", listener);
		expect(doc.buf.len).toBe(6); // Only one native listen and no unlisten yet.
		expect(doc.buf.bytes[0]).toBe(10);
		panel.remove();
		expect(doc.valueCache.size).toBe(0);
		doc.valueCache.set(input.id, "x");
		doc.detached(panel);
		expect(doc.valueCache.size).toBe(0);
		doc.body.appendChild(panel);
		expect(listening.get(input.id)?.deref() === input).toBe(true);
		doc.flush();
		input.removeEventListener("input", noop);
		doc.flush();
		input.removeEventListener("pointerdown", noop);
		expect(doc.buf.len).toBe(6);
		expect(doc.buf.bytes[0]).toBe(11);
		expect(listening.size).toBe(0);
		for (const type of ["input", "change"]) {
			input.addEventListener(type, noop);
			const edit = { data: "original" } as UIEvent;
			input.fire(type, edit);
			doc.flush();
			input.value = "original";
			expect(doc.buf.len).toBe(0); // Controlled echoes must not overwrite newer typing.
			input.removeEventListener(type, noop);
			doc.flush();
			input.fire(type, edit); // A late event must not repopulate the cache.
			expect(doc.valueCache.size).toBe(0);
			// Native edits now happen without sending any events to JS.
			input.value = "original";
			expect(doc.buf.bytes[0]).toBe(13);
			expect(doc.buf.len > 0).toBe(true);
			doc.flush();
			input.value = "original";
			expect(doc.buf.len > 0).toBe(true);
			input.addEventListener(type, noop);
			doc.flush();
			input.value = "original";
			expect(doc.buf.len > 0).toBe(true);
			input.removeEventListener(type, noop);
		}
		for (let i = 0; i < 10000; i++) {
			const el = doc.body.appendChild(doc.createElement("input"));
			el.addEventListener("input", noop);
			el.value = String(i);
			el.removeEventListener("input", noop);
			el.remove();
		}
		doc.flush();
		expect(doc.valueCache.size).toBe(0);
		expect(listening.size).toBe(0);
		doc.dispose();
	});
});

describe("components on a UIDocument", () => {
	// Warren gives each task a budget, and earlier tests may have used it up.
	beforeEach(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
	const mount = (app: () => unknown) => {
		const { backend, doc } = make();
		const stop = render(app as any, doc.body as unknown as Element);
		return { backend, doc, stop, text: () => doc.body.textContent };
	};
	test("Show, For, Switch, Match, Fragment and Portal", async () => {
		const [on, setOn] = signal(true), [items, setItems] = signal(["a", "b"]);
		const { doc } = make();
		const elsewhere = doc.body.appendChild(doc.createElement("aside")), root = doc.body.appendChild(doc.createElement("main"));
		const stop = render((() => jsx(Fragment as any, { children: [
			jsx(Show as any, { when: live(() => on()), fallback: "off", children: "on" }),
			jsx(For as any, { each: live(() => items()), key: (item: string) => item, children: (item: any) => jsx("li", { children: item }) }),
			jsx(Switch as any, { fallback: "none", children: [jsx(Match as any, { when: live(() => on()), children: "!" })] }),
			jsx(Portal as any, { mount: elsewhere, children: "away" }),
		] })) as any, root as unknown as Element);
		await tick();
		expect(root.textContent).toBe("onab!");
		expect(elsewhere.textContent).toBe("away");
		batch(() => { setOn(false); setItems(["b", "c"]); });
		await tick();
		expect(root.textContent).toBe("offbcnone");
		stop();
		expect([root.textContent, elsewhere.textContent]).toEqual(["", ""]);
	});

	test("signal, memo, live, store, inert and cleanup drive it", async () => {
		const [n, setN] = signal(1);
		const [state, change] = store({ name: "x" });
		const seen: number[] = [];
		let cleaned = 0;
		const app = mount(() => {
			const twice = memo(() => n() * 2);
			live(() => { inert(() => state.name); seen.push(n()); });
			cleanup(() => { cleaned++; });
			return jsx("p", { children: [live(() => twice()), live(() => state.name)] });
		});
		await tick();
		expect(app.text()).toBe("2x");
		setN(2);
		change((s) => { s.name = "y"; });
		await tick();
		expect(app.text()).toBe("4y");
		expect(seen).toEqual([1, 2]);
		app.stop();
		expect(cleaned).toBe(1);
	});
});
