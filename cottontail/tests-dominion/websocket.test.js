// A WebSocket against a server of our own (fixtures/ws.py): the states it goes through, and what each way to its end says.
import { test, assert } from "../tests/harness.js";
import { spawn } from "cottontail:process";

async function server() {
  const script = new URL("./fixtures/ws.py", import.meta.url).pathname;
  const child = spawn(["python3", "-I", script], { stdout: "pipe", stderr: "inherit" });
  const lines = child.stdout.lines();
  const port = Number((await lines.next()).value);
  return { url: `ws://127.0.0.1:${port}`, lines, stop: () => child.kill("SIGKILL") };
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
/** Everything a socket says until it has closed, each with the state it was in then. */
function story(ws) {
  return new Promise(resolve => {
    const seen = [];
    ws.onopen = () => seen.push(`open ${ws.readyState}`);
    ws.onmessage = e => seen.push(`message ${e.data} ${ws.readyState}`);
    ws.onerror = () => seen.push(`error ${ws.readyState}`);
    ws.onclose = e => { seen.push(`close ${e.code} ${JSON.stringify(e.reason)} ${e.wasClean} ${ws.readyState}`); resolve(seen); };
  });
}

test("the server's close is answered, and the end is clean", async () => {
  const s = await server();
  try {
    const ws = new WebSocket(`${s.url}/clean`);
    assert.equal(ws.readyState, WebSocket.CONNECTING);
    assert.deepEqual(await story(ws), ["open 1", 'close 1000 "bye" true 3']);
    ws.close();
    ws.send("late");
    assert.equal(ws.readyState, WebSocket.CLOSED);
  } finally { s.stop(); }
});

test("our close goes out once, is answered, and the end is clean", async () => {
  const s = await server();
  try {
    const ws = new WebSocket(`${s.url}/echo`);
    const told = story(ws);
    await new Promise(resolve => ws.addEventListener("open", resolve));
    ws.close(3001, "done");
    assert.equal(ws.readyState, WebSocket.CLOSING);
    ws.close(3002, "again");
    ws.send("not any more");
    assert.deepEqual(await told, ["open 1", 'close 3001 "done" true 3']);
    assert.equal((await s.lines.next()).value, "0bb9646f6e65", "one close frame, the first");
  } finally { s.stop(); }
});

test("a connection that ends without a close frame is an error, and closed for good", async () => {
  const s = await server();
  try {
    const ws = new WebSocket(`${s.url}/end`);
    assert.deepEqual(await story(ws), ["open 1", "error 3", 'close 1006 "" false 3']);
  } finally { s.stop(); }
});

test("a frame that breaks the protocol ends the connection after the messages before it, and it stays closed", async () => {
  const s = await server();
  try {
    const ws = new WebSocket(`${s.url}/bad`);
    assert.deepEqual(await story(ws), ["open 1", "message a 1", "error 3", 'close 1006 "" false 3']);
    await sleep(20);
    assert.equal(ws.readyState, WebSocket.CLOSED);
  } finally { s.stop(); }
});

test("closing before the connection is there ends it at once, with an error", async () => {
  const s = await server();
  try {
    const ws = new WebSocket(`${s.url}/echo`);
    const told = story(ws);
    ws.close();
    assert.equal(ws.readyState, WebSocket.CLOSED);
    assert.deepEqual(await told, ["error 3", 'close 1006 "" false 3']);
  } finally { s.stop(); }
});

test("a close frame of one byte, or with a code that is never sent, breaks the protocol", async () => {
  const s = await server();
  try {
    for (const path of ["/one-byte", "/code-1005"]) {
      assert.deepEqual(await story(new WebSocket(`${s.url}${path}`)), ["open 1", "error 3", 'close 1006 "" false 3'], path);
    }
  } finally { s.stop(); }
});
