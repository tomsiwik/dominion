// A socket against a server of our own (fixtures/tcp.py): what each state of the connection answers to a read and a write.
import { test, assert } from "../tests/harness.js";
import { spawn } from "cottontail:process";
import { connect } from "cottontail:net";

async function server() {
  const script = new URL("./fixtures/tcp.py", import.meta.url).pathname;
  const child = spawn(["python3", "-I", script], { stdout: "pipe", stderr: "inherit" });
  const port = Number((await child.stdout.lines().next()).value);
  return { port, stop: () => child.kill("SIGKILL") };
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const text = bytes => new TextDecoder().decode(bytes);
/** A socket that has told the server what to do, and whether it has closed. */
async function open(s, mode) {
  const socket = await connect({ hostname: "127.0.0.1", port: s.port });
  const seen = { closed: false };
  socket.closed.then(() => { seen.closed = true; });
  await socket.write(`${mode}\n`);
  return { socket, seen, reader: socket.readable.getReader() };
}

test("reads wait for bytes, one after the other", async () => {
  const s = await server();
  try {
    const { socket, reader } = await open(s, "echo");
    const first = reader.read();
    await socket.write("one");
    assert.equal(text((await first).value), "one");
    await socket.write("two");
    assert.equal(text((await reader.read()).value), "two");
    socket.close();
    assert.deepEqual(await reader.read(), { value: undefined, done: true });
  } finally { s.stop(); }
});

test("after the peer's end, a read gets what had arrived and then the end, and the socket is closed", async () => {
  const s = await server();
  try {
    const { socket, seen, reader } = await open(s, "end");
    // The end comes while nobody reads.
    await sleep(200);
    assert.equal(seen.closed, false, "nothing is read before it is asked for");
    assert.equal(text((await reader.read()).value), "hi");
    assert.deepEqual(await reader.read(), { value: undefined, done: true });
    await socket.closed;
    await assert.rejects(socket.write("x"), /closed/);
  } finally { s.stop(); }
});

test("after a reset, a read gets what had arrived and then the error, and the socket is closed", async () => {
  const s = await server();
  try {
    const { socket, reader } = await open(s, "reset");
    await sleep(200);
    assert.equal(text((await reader.read()).value), "hi");
    await assert.rejects(reader.read(), /ConnectionResetByPeer/);
    await socket.closed;
  } finally { s.stop(); }
});

test("closing ends a read that waits, and a socket that is closed reads its end", async () => {
  const s = await server();
  try {
    const { socket, reader } = await open(s, "echo");
    const waiting = reader.read();
    socket.close();
    assert.deepEqual(await waiting, { value: undefined, done: true });
    assert.deepEqual(await reader.read(), { value: undefined, done: true });
    await socket.closed;
  } finally { s.stop(); }
});
