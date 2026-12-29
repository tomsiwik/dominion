// A hostile page next to an isolated preload script. After packages/electron/tests/apps/isolate.page.js. It reports what went wrong.
(async () => {
const { api } = globalThis, say = JSON.stringify, out = webkit.messageHandlers.eventBridge, post = out.postMessage.bind(out);
const wrong = [];
const mine = (v) => { const F = v?.constructor?.constructor; return typeof F !== "function" || F("return this")() === globalThis; };
const check = (what, want, f) => { let got; try { got = f(); } catch (e) { got = `threw ${e?.message}`; } if (say(got) !== say(want)) wrong.push([what, got]); };
const name = (f) => { try { f(); return "passed"; } catch (e) { return [e.message, mine(e), e instanceof Error, e.secret ?? null]; } };

check("nothing of the preload script is here", ["undefined", "undefined", "undefined", "undefined", "undefined", "undefined"], () =>
	[typeof preloadSecret, typeof ipcRenderer, typeof require, typeof __dominionElectron, typeof webkit.messageHandlers.dominionWorld, typeof __electrobunHostBridge]);
check("no other handler", ["undefined", "undefined"], () => [typeof webkit.messageHandlers.hostBridge, typeof webkit.messageHandlers.internalBridge]);
check("own realm", [], () => [api, api.list, api.list[1], api.date, api.bytes, api.echo, api.echo({ a: [1] }), api.echo(new Map([[1, {}]])), api.reject().catch(() => {}), api.echo(() => {})].map((v, i) => mine(v) ? -1 : i).filter((i) => i >= 0));
check("values", [7, [1, { a: 2 }], 5, [1, 2], true, true, 7], () => [api.number, api.list, api.date.getTime(), [...api.bytes], Object.isFrozen(api), Object.isFrozen(api.list), api.that()]);
check("arguments are the preload script's own", Array(8).fill(true), () => api.mine({}, [], () => {}, new Date(), new Map(), new Error("x"), Promise.resolve(), new Uint8Array(1)));
check("a throw", ["no", true, true, null], () => name(() => api.fail()));
await api.reject().then(() => wrong.push(["rejection", "resolved"]), (e) => check("a rejection", ["later", true, true], () => [e.message, mine(e), e instanceof Error]));
check("a function comes back as itself", [true, 1, 3], () => { const f = () => 1; return [api.echo(f) === f, api.call(f), api.echo(api.echo)(3)]; });
check("a cycle", true, () => { const a = {}; a.a = a; const b = api.echo(a); return b.a === b && b !== a; });
check("the API cannot be replaced", ["object", "function"], () => { try { globalThis.api = 1; } catch {} try { api.echo = 1; } catch {} return [typeof globalThis.api, typeof api.echo]; });
check("stack overflow in the preload script", [true, true], () => { try { api.overflow(); } catch (e) { return [mine(e), e instanceof Error]; } });
check("stack overflow in the page's function", [true, true, "string"], () => api.caught(function f() { return f(); }));
check("called with a nearly full stack", [[], 1], () => {
	const bad = []; let n = 0;
	const f = () => { try { f(); } catch {} if (n++ < 200) { try { api.echo({ a: 1 }); } catch (e) { if (!mine(e)) bad.push(String(e)); } } };
	f(); return [bad, api.echo(1)];
});
check("a proxy", 1, () => { try { api.echo(new Proxy({}, { ownKeys() { throw 1; }, get() { throw 1; } })); } catch {} return api.echo(1); });
check("odd throws", Array(3).fill([true, true, "string"]), () => [() => { throw null; }, () => { throw { get message() { throw 1; } }; }, () => { throw new Proxy({}, { get() { throw 1; } }); }].map((f) => api.caught(f)));
check("__proto__ is a plain property", [null, null, 0, '{"a":[1]}'], () => { api.echo(JSON.parse('{"__proto__":{"evil":1},"constructor":{"prototype":{"evil":1}}}')); return api.clean(); });
check("elements cross as themselves", [true, true, true], () => [api.body() === document.body, api.sameBody(document.body), api.echo(document.body) === document.body]);

// The page catches what its own half sends, and learns the element between the worlds.
const real = EventTarget.prototype.dispatchEvent, seen = [];
let node, texts = [];
EventTarget.prototype.dispatchEvent = function (e) { node = this; return real.call(this, e); };
api.echo(1);
EventTarget.prototype.dispatchEvent = real;
check("the page's half keeps its own functions", "undefined", () => typeof node);
// The test hands over that element, which a page can't get. Even then only what was given out can be called.
{
	const between = globalThis.leaked;
	check("the element between the worlds", true, () => between instanceof Element);
	const cross = (text) => { let answer = null; const hear = (e) => { answer = e.detail; }; between.addEventListener("ia", hear); between.dispatchEvent(new CustomEvent("i", { detail: text })); between.removeEventListener("ia", hear); return answer; };
	const ids = {};
	between.addEventListener("i", (e) => { if (e.detail[2] === "c") ids.last = JSON.parse(e.detail)[1]; });
	api.own(1); const own = ids.last; api.echo(1); const echo = ids.last;
	check("a forged call of an exposed function", '["v",5]', () => cross(say(["c", echo, ["a", 5]])));
	const bad = [], odd = [["@", "__proto__"], ["@", "constructor"], ["@", -1], ["@", 9], ["@", "0"], ["f", "x"], ["p", {}], ["h", 1e9], ["h", "constructor"], ["E", 0], ["E", "length"], ["zz"], { a: 1 },
		["w", { x: ["@", "constructor"] }], ["w", { x: ["@", "__proto__"] }], ["w", { x: ["e", "constructor", "x"] }], ["w", { x: ["t", "constructor", ["B", ""], 0, 0] }], ["w", 1], ["w", null], [["a"]], []];
	const nest = [(v) => v, (v) => ["a", v], (v) => ["o", "n", v], (v) => ["o", "list", ["a", ["o", "x", v]]]];
	for (const v of odd) for (const f of nest) {
		const answer = cross(say(["c", own, ["a", f(v)]]));
		if (typeof answer !== "string" || (JSON.parse(answer)[0] !== "e" && answer.includes("true"))) bad.push([f(v), answer]);
	}
	for (const text of ["", "{", "null", "[]", "{}", "0", '"x"', "[".repeat(1e5), '["x","evil",1]', '["c"]', '["c",-1,["a"]]', '["c","constructor",["a"]]', '["c",1e9,["a"]]', `["c",${own},5]`, '["s",1,true,5]', '["r","constructor",1]', '["j",1,true,"1"]', '["j","x",true,"{"]']) {
		const answer = cross(text);
		if (typeof answer !== "string" || JSON.parse(answer)[0] !== "e" && answer !== '["v",["u"]]') bad.push([text.slice(0, 30), answer]);
	}
	check("forged messages", [], () => bad);
	check("the bridge still works", [1, "undefined"], () => [api.echo(1), typeof globalThis.evil]);
	// Too many releases only end what the page itself was given.
	cross(say(["r", echo, 99]));
	check("a released function", ["The function is gone", true, true, null], () => name(() => api.echo(1)));
	check("the others stay", 7, () => api.that());
}
for (const kind of ["dominionWorld", "dominionElectron"]) check(`posting to ${kind}`, true, () => { try { webkit.messageHandlers[kind].postMessage("x"); return false; } catch { return true; } });
for (const text of ['["x","ipc","ok",0,{"a":["page"]}]', "junk"]) post(text);
post(say({ id: "webviewEvent", type: "message", payload: { id: __electrobunWebviewId, eventName: "world-message", detail: '["x","ipc","ok",0,{"a":["page"]}]' } }));

// From here on the page's built-ins lie. The preload script must notice nothing.
Object.prototype.evil = "evil"; Array.prototype.evil = "evil";
const { apply } = Reflect, call = Function.prototype.call;
for (const [o, k] of [[JSON, "parse"], [JSON, "stringify"], [Array.prototype, "map"], [Array.prototype, "push"], [Map.prototype, "get"], [Map.prototype, "set"], [Promise.prototype, "then"], [Object, "defineProperty"], [Object, "keys"], [Reflect, "apply"], [window, "postMessage"], [EventTarget.prototype, "addEventListener"], [EventTarget.prototype, "dispatchEvent"]]) {
	const f = o[k]; o[k] = function (...a) { seen[seen.length] = this; for (const x of a) seen[seen.length] = x; return apply(f, this, a); };
}
const ObjectReal = Object, PromiseReal = Promise;
globalThis.Object = function () { throw new Error("evil Object"); };
globalThis.Promise = function () { throw new Error("evil Promise"); };
let r; try { r = say(api.clean()); } catch (e) { r = String(e); }
globalThis.Object = ObjectReal; globalThis.Promise = PromiseReal;
delete Object.prototype.evil; delete Array.prototype.evil;
if (r !== '[null,null,0,"{\\"a\\":[1]}"]') wrong.push(["clean after pollution", r]);
try { api.call((x) => x, { b: 1 }); api.keep(() => "page"); api.send("preload"); } catch (e) { wrong.push(["failed after pollution", String(e)]); }
let foreign = 0; for (const x of seen) { try { if (!mine(x)) foreign++; } catch {} }
if (foreign) wrong.push(["objects of the preload script seen by the page", foreign]);
if (seen.some((x) => typeof x === "string" && x.includes("secret"))) wrong.push(["the secret passed by", 1]);
post(`hostile ${say(wrong)}`);
})().catch((e) => webkit.messageHandlers.eventBridge.postMessage(`hostile failed ${e?.message} ${e?.stack}`));
