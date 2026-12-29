// A body is nothing, bytes, a stream, or used up. Each step between them, and what must not be a step.
import { test, assert } from "../tests/harness.js";

const stream = (...chunks) => new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close(); } });

test("a body whose stream is locked refuses to be read, and is not used up by that", async () => {
  const response = new Response(stream("a", "b"));
  const reader = response.body.getReader();
  await assert.rejects(response.text(), /locked/);
  assert.equal(response.bodyUsed, false);
  reader.releaseLock();
  assert.equal(await response.text(), "ab");
  assert.equal(response.bodyUsed, true);
  await assert.rejects(response.text(), /consumed/);
});

test("bytes that were read are gone: the stream asked for afterwards is at its end", async () => {
  const response = new Response("hi");
  assert.equal(response.bodyUsed, false);
  assert.equal(await response.text(), "hi");
  assert.equal(response.bodyUsed, true);
  const body = response.body;
  assert.ok(body instanceof ReadableStream);
  assert.equal(response.body, body, "the same stream each time");
  assert.deepEqual(await body.getReader().read(), { value: undefined, done: true });
  assert.equal(response.bodyUsed, true);
  await assert.rejects(response.text(), /consumed/);
  assert.throws(() => response.clone(), /used/);
});

test("bytes become a stream when it is asked for, and reading the stream uses the body up", async () => {
  const response = new Response("hi");
  const body = response.body;
  assert.equal(response.bodyUsed, false);
  assert.equal(response.body, body);
  assert.equal(new TextDecoder().decode((await body.getReader().read()).value), "hi");
  assert.equal(response.bodyUsed, true);
  await assert.rejects(response.text(), /consumed/);
  const other = new Response("ho");
  other.body;
  assert.equal(await other.text(), "ho");
});

test("no body stays no body", async () => {
  const response = new Response(null);
  assert.equal(response.body, null);
  assert.equal(await response.text(), "");
  assert.equal(response.body, null);
  assert.equal(response.bodyUsed, false);
  assert.equal(response.clone().body, null);
});

test("a copy has the body too, of bytes and of a stream", async () => {
  const bytes = new Response("hi"), copy = bytes.clone();
  assert.deepEqual([await bytes.text(), await copy.text()], ["hi", "hi"]);
  const streamed = new Response(stream("a", "b")), second = streamed.clone();
  assert.deepEqual([await streamed.text(), await second.text()], ["ab", "ab"]);
  const request = new Request("http://localhost/", { method: "POST", body: "hi" });
  assert.equal(await request.clone().text(), "hi");
  assert.equal(await request.text(), "hi");
  assert.throws(() => request.clone(), /consumed/);
});
