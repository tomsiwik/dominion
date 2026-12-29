// A framework's server in the main process: files of the client's build, the server for the rest, one request at a time.
import { makeTempDir, mkdir, remove, writeFile } from "cottontail:fs";
import { AsyncLocalStorage } from "../node/async_hooks.ts";
import { Buffer } from "../node/buffer.ts";
import { serve } from "../entries/server.ts";
import { expect, test } from "./expect.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a file of the client's build is served as it is, and nothing outside its folder", async () => {
	const outside = await makeTempDir(), files = `${outside}/client`;
	await mkdir(files);
	await writeFile(`${outside}/secret.txt`, "secret");
	await writeFile(`${files}/app.js`, "let a = 1;");
	const asked: string[] = [];
	const handler = serve({ fetch: (request) => { asked.push(new URL(request.url).pathname); return new Response("from the server", { status: 201 }); } }, { files });
	const script = await handler(new Request("app://start/app.js"));
	expect([script.status, script.headers.get("content-type"), await script.text()]).toEqual([200, "text/javascript; charset=utf-8", "let a = 1;"]);
	for (const path of ["/", "/about", "/missing.js", "/..%2fsecret.txt", "/%2e%2e%2fsecret.txt", "/sub/"]) expect((await handler(new Request(`app://start${path}`))).status).toBe(201);
	// A file is never the answer to a request that sends something.
	expect(await (await handler(new Request("app://start/app.js", { method: "POST", body: "x" }))).text()).toBe("from the server");
	expect(asked).toHaveLength(7);
	await remove(outside, { recursive: true });
});

test("requests reach the server one after another, each with its own store", async () => {
	const store = new AsyncLocalStorage<string>();
	const seen: string[] = [];
	const handler = serve(async (request) => store.run(request.url, async () => {
		await pause(request.url.endsWith("slow") ? 20 : 1);
		seen.push(`${request.url} had ${store.getStore()}`.replaceAll("http://localhost", "app://a"));
		// The body is made after the handler returned.
		return new Response(new ReadableStream({ async start(c) { await pause(5); c.enqueue(new TextEncoder().encode(String(store.getStore()).replace("http://localhost", "app://a"))); c.close(); } }));
	}), { files: "/nowhere" });
	const [slow, fast] = await Promise.all([handler(new Request("app://a/slow")), handler(new Request("app://a/fast"))]);
	expect(seen).toEqual(["app://a/slow had app://a/slow", "app://a/fast had app://a/fast"]);
	expect([await slow.text(), await fast.text()]).toEqual(["app://a/slow", "app://a/fast"]);
	expect(store.getStore()).toBe(undefined);
});

test("the server sees an address with an origin, and the request as it was sent", async () => {
	const handler = serve(async (request) => new Response(JSON.stringify([request.url, new URL(request.url).origin, request.method, request.headers.get("x-a"), await request.text()])), { files: "/nowhere" });
	expect(new URL("app://start/a").origin).toBe("null");
	expect(await (await handler(new Request("app://start/_fn/a%20b?c=1", { method: "POST", headers: { "x-a": "1" }, body: "雪" }))).json())
		.toEqual(["http://localhost/_fn/a%20b?c=1", "http://localhost", "POST", "1", "雪"]);
	const other = serve((request) => new Response(request.url), { files: "/nowhere", origin: "https://app.example" });
	expect(await (await other(new Request("app://start/x"))).text()).toBe("https://app.example/x");
});

test("the app's own pages are the server's own origin, and other origins stay other", async () => {
	const handler = serve((request) => new Response(JSON.stringify([request.headers.get("origin"), request.headers.get("referer")])), { files: "/nowhere" });
	const from = async (origin: string, referer: string) => (await handler(new Request("app://start/_serverFn/1", { method: "POST", headers: { origin, referer }, body: "{}" }))).json();
	expect(await from("app://start", "app://start/about?x=1")).toEqual(["http://localhost", "http://localhost/about?x=1"]);
	expect(await from("app://other", "app://other/")).toEqual(["app://other", "app://other/"]);
	expect(await from("https://evil.example", "app://start.evil.example/")).toEqual(["https://evil.example", "app://start.evil.example/"]);
});

test("a server that fails doesn't stop the next request", async () => {
	let n = 0;
	const handler = serve(() => { if (!n++) throw new Error("no"); return new Response("ok"); }, { files: "/nowhere" });
	let message = "";
	await handler(new Request("app://a/")).catch((error) => { message = error.message; });
	expect(message).toBe("no");
	expect(await (await handler(new Request("app://a/"))).text()).toBe("ok");
});

test("the stand-in for Buffer reads the encodings servers use", () => {
	expect([...Buffer.from("aé")]).toEqual([97, 195, 169]);
	expect([...Buffer.from("YWI=", "base64")]).toEqual([97, 98]);
	expect([...Buffer.from("6162", "hex")]).toEqual([97, 98]);
	expect(Buffer.byteLength("é")).toBe(2);
	expect([...Buffer.concat([new Uint8Array([1]), new Uint8Array([2, 3])])]).toEqual([1, 2, 3]);
});
