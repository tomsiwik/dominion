// The HTTP client against a server of our own (fixtures/http.py), for what upstream's tests leave out.
import { test, assert } from "../tests/harness.js";
import { spawn } from "cottontail:process";

async function server(ports = 1) {
  const script = new URL("./fixtures/http.py", import.meta.url).pathname;
  const child = spawn(["python3", "-I", script, String(ports)], { stdout: "pipe", stderr: "inherit" });
  const urls = (await child.stdout.lines().next()).value.split(" ").map(port => `http://127.0.0.1:${port}`);
  return { url: urls[0], urls, stop: () => child.kill("SIGKILL") };
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const TEXT = "the quick brown fox jumps over the lazy dog. ".repeat(40);

test("a deflate body that comes in two pieces is unpacked, with and without the zlib header", async () => {
  const s = await server();
  try {
    assert.equal(await (await fetch(`${s.url}/parts`)).text(), TEXT);
    assert.equal(await (await fetch(`${s.url}/parts?raw`)).text(), TEXT);
  } finally { s.stop(); }
});

test("a connection that fails between two reads fails the next read, after what had arrived", async () => {
  const s = await server();
  try {
    const response = await fetch(`${s.url}/reset`);
    assert.equal(response.status, 200);
    // The reset comes while nobody reads.
    await sleep(400);
    const reader = response.body.getReader();
    let got = 0, error = null;
    try { for (;;) { const { value, done } = await reader.read(); if (done) break; got += value.length; } }
    catch (e) { error = e; }
    assert.ok(error instanceof Error, `the read ended without an error after ${got} bytes`);
    assert.equal(got, 100, "what had arrived before the reset is read first");
  } finally { s.stop(); }
});

test("a connection that the server closed while it waited leaves its place to one that works", async () => {
  const s = await server(10);
  try {
    // As many as may wait at a time, and each one is closed by its server.
    for (const url of s.urls.slice(1, 9)) assert.equal(await (await fetch(`${url}/leave`)).text(), "ok");
    await sleep(200);
    assert.equal(await (await fetch(`${s.urls[9]}/keep`)).text(), "1");
    assert.equal(await (await fetch(`${s.urls[9]}/keep`)).text(), "1", "the second request went over the same connection");
  } finally { s.stop(); }
});
