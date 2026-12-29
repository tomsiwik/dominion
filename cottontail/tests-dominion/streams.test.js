// The states of the streams, step by step, where upstream's tests only pass through them.
import { test, assert } from "../tests/harness.js";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
/** A stream that gives 1, 2, ... one every few milliseconds, and its record of how it was cancelled. */
function ticking(count) {
  const seen = { cancelled: 0, reason: undefined };
  let n = 0, timer;
  const stream = new ReadableStream({
    start(c) { timer = setInterval(() => { if (n < count) c.enqueue(++n); else { clearInterval(timer); c.close(); } }, 3); },
    cancel(reason) { clearInterval(timer); seen.cancelled++; seen.reason = reason; },
  });
  return { stream, seen };
}

test("tee: two reads at once on one branch both get their chunk", async () => {
  const [a, b] = ticking(3).stream.tee();
  const reader = b.getReader();
  // The first branch has asked already, so the second one's asking finds the read under way.
  await sleep(0);
  const both = await Promise.race([Promise.all([reader.read(), reader.read()]), sleep(500).then(() => "the second read hangs")]);
  assert.deepEqual(both, [{ value: 1, done: false }, { value: 2, done: false }]);
  assert.deepEqual(await reader.read(), { value: 3, done: false });
  assert.deepEqual(await reader.read(), { value: undefined, done: true });
  const all = []; for await (const x of a) all.push(x);
  assert.deepEqual(all, [1, 2, 3], "the other branch has everything, read or not");
});

test("tee: one cancelled branch leaves the source to the other", async () => {
  const { stream, seen } = ticking(100);
  const [a, b] = stream.tee();
  await a.cancel("first");
  assert.equal(seen.cancelled, 0, "one branch still reads");
  const reader = b.getReader();
  assert.deepEqual(await reader.read(), { value: 1, done: false });
  assert.deepEqual(await reader.read(), { value: 2, done: false });
  await reader.cancel();
});

test("tee: the source is cancelled when both branches are, with both reasons in the order of the branches", async () => {
  const { stream, seen } = ticking(100);
  const [a, b] = stream.tee();
  const reader = a.getReader();
  await b.cancel("second");
  assert.deepEqual(await reader.read(), { value: 1, done: false });
  await reader.cancel("first");
  assert.equal(seen.cancelled, 1);
  assert.deepEqual(seen.reason, ["first", "second"]);
});

test("tee: an error of the source reaches both branches, and the end too", async () => {
  let fail;
  const [a, b] = new ReadableStream({ start(c) { fail = e => c.error(e); } }).tee();
  const reads = [a.getReader().read(), b.getReader().read()];
  fail(new Error("broke"));
  await assert.rejects(reads[0], /broke/);
  await assert.rejects(reads[1], /broke/);
  const [c, d] = new ReadableStream({ start(x) { x.close(); } }).tee();
  assert.deepEqual(await c.getReader().read(), { value: undefined, done: true });
  assert.deepEqual(await d.getReader().read(), { value: undefined, done: true });
});

/** A sink whose write and close wait until they are let go, and its record of what it was asked. */
function slowSink() {
  const seen = [];
  let release;
  const gate = () => new Promise(resolve => { release = resolve; });
  const sink = {
    write(chunk) { seen.push(`write ${chunk}`); return gate(); },
    close() { seen.push("close"); return gate(); },
    abort(reason) { seen.push(`abort ${reason}`); },
  };
  return { sink, seen, release: () => release() };
}
const outcome = promise => promise.then(() => "done", e => `failed ${e instanceof Error ? e.constructor.name : e}`);

test("writable: an abort waits for the write that is under way, and what waited behind it does not start", async () => {
  const { sink, seen, release } = slowSink();
  const stream = new WritableStream(sink, { highWaterMark: 4 });
  const writer = stream.getWriter();
  const first = outcome(writer.write("a")), second = outcome(writer.write("b"));
  await sleep(0);
  const aborted = outcome(writer.abort("stop")), again = outcome(writer.abort("other"));
  assert.equal(writer.desiredSize, null);
  assert.equal(await outcome(writer.write("c")), "failed stop");
  await sleep(0);
  assert.deepEqual(seen, ["write a"], "the sink is not told while it writes");
  release();
  assert.deepEqual(await Promise.all([first, second, aborted, again]), ["done", "failed stop", "done", "done"]);
  assert.deepEqual(seen, ["write a", "abort stop"]);
  assert.equal(await outcome(writer.closed), "failed stop");
  assert.equal(await outcome(writer.abort("late")), "done");
  assert.deepEqual(seen, ["write a", "abort stop"]);
});

test("writable: a close that is under way wins over an abort", async () => {
  const { sink, seen, release } = slowSink();
  const writer = new WritableStream(sink).getWriter();
  const closed = outcome(writer.close());
  await sleep(0);
  const aborted = outcome(writer.abort("stop"));
  await sleep(0);
  release();
  assert.deepEqual(await Promise.all([closed, aborted, outcome(writer.closed)]), ["done", "done", "done"]);
  assert.deepEqual(seen, ["close"]);
  assert.equal(writer.desiredSize, 0);
});

test("writable: an abort at rest tells the sink, and a close that only waited does not run", async () => {
  const { sink, seen, release } = slowSink();
  const writer = new WritableStream(sink).getWriter();
  const written = outcome(writer.write("a")), closed = outcome(writer.close());
  await sleep(0);
  const aborted = outcome(writer.abort("stop"));
  release();
  assert.deepEqual(await Promise.all([written, closed, aborted]), ["done", "failed stop", "done"]);
  assert.deepEqual(seen, ["write a", "abort stop"]);
  const idle = slowSink(), other = new WritableStream(idle.sink).getWriter();
  assert.equal(await outcome(other.abort("now")), "done");
  assert.deepEqual(idle.seen, ["abort now"]);
  assert.equal(await outcome(other.write("x")), "failed now");
});

test("writable: each state answers a write, a close and the wish for more in its own way", async () => {
  let control;
  const stream = new WritableStream({ start(c) { control = c; } });
  const writer = stream.getWriter();
  assert.equal(writer.desiredSize, 1);
  await writer.ready;
  await writer.write("a");
  const closing = writer.close();
  assert.equal(await outcome(writer.write("b")), "failed TypeError");
  assert.equal(await outcome(writer.close()), "failed TypeError");
  await closing;
  assert.equal(writer.desiredSize, 0);
  control.error(new RangeError("late"));
  assert.equal(await outcome(writer.closed), "done", "what has closed does not fail afterwards");
  const failing = new WritableStream({ start(c) { control = c; } }).getWriter();
  await sleep(0);
  control.error(new RangeError("broke"));
  assert.equal(failing.desiredSize, null);
  assert.deepEqual(await Promise.all([outcome(failing.write("a")), outcome(failing.close()), outcome(failing.ready), outcome(failing.closed)]),
    ["failed RangeError", "failed RangeError", "failed RangeError", "failed RangeError"]);
});

test("writable: a wish for more that nobody waits for does no harm when the writer lets go", async () => {
  const stream = new WritableStream({}, { highWaterMark: 0 });
  const writer = stream.getWriter();
  writer.ready;
  const asked = writer.ready;
  writer.releaseLock();
  assert.equal(await outcome(asked), "failed TypeError");
  // The one above that nobody looked at would end the program as a promise that failed unheard.
  await sleep(5);
});

test("an abort still ends a write that nobody takes: of a transform that nobody reads, and of a pipe to a child that does not read", async () => {
  const transform = new TransformStream();
  const writer = transform.writable.getWriter();
  const stuck = outcome(writer.write("a"));
  await sleep(5);
  const quick = promise => Promise.race([outcome(promise), sleep(1000).then(() => "hangs")]);
  assert.equal(await quick(writer.abort("stop")), "done");
  assert.equal(await stuck, "failed stop");
  await assert.rejects(transform.readable.getReader().read());

  const { spawn } = await import("cottontail:process");
  const child = spawn(["sleep", "30"], { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
  try {
    const pipe = child.stdin.getWriter();
    const full = outcome(pipe.write(new Uint8Array(4 << 20)));
    await sleep(50);
    assert.equal(await quick(pipe.abort("stop")), "done");
    assert.ok((await Promise.race([full, sleep(1000).then(() => "hangs")])).startsWith("failed"));
  } finally { child.kill("SIGKILL"); }
});

test("readable: a stream that was closed with chunks waiting gives them, takes no more, and then is at its end", async () => {
  let control;
  const stream = new ReadableStream({ start(c) { control = c; } }, { highWaterMark: 4 });
  control.enqueue("a"); control.enqueue("b");
  assert.equal(control.desiredSize, 2);
  control.close();
  assert.throws(() => control.enqueue("c"), TypeError);
  assert.throws(() => control.close(), TypeError);
  const reader = stream.getReader();
  let ended = false;
  reader.closed.then(() => { ended = true; });
  assert.deepEqual(await reader.read(), { value: "a", done: false });
  await sleep(0);
  assert.equal(ended, false, "one chunk still waits");
  assert.deepEqual(await reader.read(), { value: "b", done: false });
  await sleep(0);
  assert.equal(ended, true);
  assert.deepEqual(await reader.read(), { value: undefined, done: true });
  assert.equal(control.desiredSize, 0);
  control.error(new Error("late"));
  assert.deepEqual(await reader.read(), { value: undefined, done: true }, "what has ended does not fail afterwards");
  assert.equal(await outcome(reader.cancel()), "done");
});

test("readable: an error or a cancel while chunks wait drops them", async () => {
  let control, cancelled = 0;
  const failing = new ReadableStream({ start(c) { control = c; } }, { highWaterMark: 4 });
  control.enqueue("a"); control.close();
  control.error(new RangeError("broke"));
  assert.equal(control.desiredSize, null);
  const reader = failing.getReader();
  assert.equal(await outcome(reader.read()), "failed RangeError");
  assert.equal(await outcome(reader.closed), "failed RangeError");
  assert.equal(await outcome(reader.cancel()), "failed RangeError");
  assert.throws(() => control.enqueue("b"), TypeError);
  const left = new ReadableStream({ start(c) { control = c; }, cancel() { cancelled++; } }, { highWaterMark: 4 });
  control.enqueue("a"); control.close();
  await left.cancel("enough");
  assert.equal(cancelled, 1);
  const after = left.getReader();
  assert.deepEqual(await after.read(), { value: undefined, done: true });
  await after.cancel();
  assert.equal(cancelled, 1, "the source is told once");
});

test("readable: the source is asked after it has started, one question at a time, and again when more was wanted meanwhile", async () => {
  const seen = [];
  let started, answer, n = 0;
  const stream = new ReadableStream({
    start() { return new Promise(resolve => { started = resolve; }); },
    pull(c) { seen.push("asked"); return new Promise(resolve => { answer = () => { c.enqueue(++n); seen.push("answered"); resolve(); }; }); },
  }, { highWaterMark: 0 });
  const reader = stream.getReader();
  const reads = [reader.read(), reader.read(), reader.read()];
  await sleep(0);
  assert.deepEqual(seen, [], "not before the start is over");
  started();
  await sleep(0);
  assert.deepEqual(seen, ["asked"], "three reads wait, and one question is out");
  answer();
  await sleep(0);
  assert.deepEqual(seen, ["asked", "answered", "asked"]);
  answer();
  await sleep(0);
  answer();
  assert.deepEqual((await Promise.all(reads)).map(r => r.value), [1, 2, 3]);
  await sleep(0);
  assert.deepEqual(seen, ["asked", "answered", "asked", "answered", "asked", "answered"], "nobody waits: no further question");
});

/** Everything that `stream` gives, or how it failed. */
const drained = stream => outcome((async () => { for await (const _ of stream) {} })());

test("transform: a terminate inside flush ends the readable side, and the close that is under way goes on", async () => {
  const transform = new TransformStream({ flush(c) { c.enqueue("last"); c.terminate(); c.terminate(); c.error(new RangeError("late")); } });
  const chunks = [];
  const read = (async () => { for await (const x of transform.readable) chunks.push(x); })();
  const writer = transform.writable.getWriter();
  await writer.write("first");
  assert.deepEqual(await Promise.all([outcome(writer.close()), outcome(writer.closed), outcome(read)]), ["done", "done", "done"]);
  assert.deepEqual(chunks, ["first", "last"]);
});

test("transform: each state answers an error, a terminate and a write in its own way", async () => {
  // Open, then terminated: the readable side ends, the writable side fails, and nothing afterwards changes that.
  let control;
  const ended = new TransformStream({ start(c) { control = c; } });
  const writer = ended.writable.getWriter();
  control.terminate();
  control.error(new RangeError("late"));
  control.terminate();
  assert.equal(await drained(ended.readable), "done");
  assert.deepEqual(await Promise.all([outcome(writer.write("a")), outcome(writer.closed)]), ["failed TypeError", "failed TypeError"]);
  // Open, then failed: both sides fail with the first error.
  const broken = new TransformStream({ start(c) { control = c; } });
  const other = broken.writable.getWriter();
  control.error(new RangeError("first"));
  control.error(new SyntaxError("second"));
  control.terminate();
  assert.deepEqual(await Promise.all([drained(broken.readable), outcome(other.write("a")), outcome(other.closed)]),
    ["failed RangeError", "failed RangeError", "failed RangeError"]);
  // Closed: an error or a terminate afterwards does not undo it.
  const whole = new TransformStream({ start(c) { control = c; } });
  const last = whole.writable.getWriter();
  const all = drained(whole.readable);
  await last.write("a");
  await last.close();
  control.error(new RangeError("late"));
  control.terminate();
  assert.deepEqual(await Promise.all([all, outcome(last.closed)]), ["done", "done"]);
  // An error inside flush fails the close.
  const failing = new TransformStream({ flush(c) { c.error(new RangeError("in flush")); } });
  const end = failing.writable.getWriter();
  assert.deepEqual(await Promise.all([outcome(end.close()), drained(failing.readable)]), ["failed RangeError", "failed RangeError"]);
});

test("pipe: an abort that comes while the destination closes does not undo a pipe that has delivered everything", async () => {
  const { sink, seen, release } = slowSink();
  sink.write = chunk => { seen.push(`write ${chunk}`); };
  const stop = new AbortController();
  const source = ReadableStream.from(["a", "b"]), dest = new WritableStream(sink);
  const piped = outcome(source.pipeTo(dest, { signal: stop.signal }));
  while (!seen.includes("close")) await sleep(1);
  stop.abort(new RangeError("late"));
  await sleep(1);
  release();
  assert.equal(await piped, "done");
  assert.deepEqual(seen, ["write a", "write b", "close"]);
  assert.equal(source.locked, false);
  assert.equal(dest.locked, false);
});

test("pipe: each state answers an abort and a failing destination in its own way", async () => {
  // Piping: the first reason stops it, and a later one does not take its place.
  let control;
  const stop = new AbortController();
  const dest = new WritableStream({ start(c) { control = c; } });
  const stalled = new ReadableStream({}, { highWaterMark: 0 });
  const stopped = stalled.pipeTo(dest, { signal: stop.signal, preventCancel: true, preventAbort: true });
  await sleep(1);
  stop.abort(new RangeError("first"));
  control.error(new SyntaxError("second"));
  assert.equal(await outcome(stopped), "failed RangeError");
  // Closing: a destination that fails still stops it.
  const { sink, seen } = slowSink();
  sink.start = c => { control = c; };
  const closing = outcome(ReadableStream.from([]).pipeTo(new WritableStream(sink)));
  while (!seen.includes("close")) await sleep(1);
  control.error(new RangeError("broke"));
  assert.equal(await closing, "failed RangeError");
  // Done: an abort afterwards reaches nobody.
  const late = new AbortController(), after = slowSink();
  after.sink.close = () => { after.seen.push("close"); };
  await ReadableStream.from([]).pipeTo(new WritableStream(after.sink), { signal: late.signal });
  late.abort(new RangeError("late"));
  await sleep(1);
  assert.deepEqual(after.seen, ["close"]);
});
