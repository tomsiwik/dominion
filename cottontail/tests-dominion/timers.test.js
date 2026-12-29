// A one-shot timer under 1 ms fires on the next turn of the loop, unless a timer callback sets it.
import { test, assert } from "../tests/harness.js";
import { readFile } from "cottontail:fs";
const file = import.meta.filename;
/** Leaves the timer callback in which the harness, or an earlier timer, runs this. */
const outside = () => readFile(file);
/** Resolves with the order in which timers fired, after `n` of them. */
const order = (n, set) => new Promise(done => { const seen = []; set(name => () => { seen.push(name); if (seen.length === n) done(seen.join(" ")); }); });

test("outside timer callbacks, 0 ms comes before 1 ms", async () => {
  await outside();
  assert.equal(await order(2, mark => { setTimeout(mark("one"), 1); setTimeout(mark("zero"), 0); }), "zero one");
});

test("timers of 0 ms fire in the order they were set", async () => {
  await outside();
  assert.equal(await order(4, mark => { for (const n of [1, 2, 3, 4]) setTimeout(mark(n), 0); }), "1 2 3 4");
  await new Promise(done => setTimeout(done, 0));
  assert.equal(await order(4, mark => { for (const n of [1, 2, 3, 4]) setTimeout(mark(n), 0); }), "1 2 3 4", "also when a timer callback sets them");
});

test("a timer that sets itself again keeps 1 ms and leaves the loop free", async () => {
  for (const again of [f => setTimeout(f, 0), f => Promise.resolve().then(() => setTimeout(f, 0))]) {
    await outside();
    let runs = 0, going = true;
    const start = performance.now();
    (function f() { runs++; if (going) again(f); })();
    let reads = 0;
    while (performance.now() - start < 200) { await readFile(file); reads++; }
    going = false;
    const ms = performance.now() - start;
    assert.ok(runs <= ms + 2, `${runs} runs in ${ms.toFixed(0)} ms`);
    assert.ok(runs > 5, `only ${runs} runs`);
    assert.ok(reads > 100, `only ${reads} reads`);
  }
});

test("setInterval keeps 1 ms", async () => {
  await outside();
  let interval;
  assert.equal(await order(2, mark => { setTimeout(mark("timeout"), 1); const f = mark("interval"); interval = setInterval(() => { clearInterval(interval); f(); }, 0); }), "timeout interval");
  let runs = 0;
  const start = performance.now(), id = setInterval(() => { runs++; }, 0);
  while (performance.now() - start < 100) await readFile(file);
  clearInterval(id);
  assert.ok(runs <= performance.now() - start + 2, `${runs} runs`);
});

test("promise jobs of a timer callback count as part of it, what follows its I/O does not", async () => {
  await outside();
  const pair = mark => { setTimeout(mark("one"), 1); setTimeout(mark("zero"), 0); };
  assert.equal(await order(2, mark => setTimeout(() => { Promise.resolve().then(() => {}).then(() => pair(mark)); }, 0)), "one zero");
  assert.equal(await order(2, mark => setTimeout(() => { readFile(file).then(() => pair(mark)); }, 0)), "zero one");
});

test("an interval whose callback takes longer than its period leaves other work its turn", async () => {
  await outside();
  let runs = 0;
  const read = await new Promise(done => {
    const id = setInterval(() => {
      // The read is asked for when the interval is under way, and done when it has run this many times.
      if (++runs === 1) readFile(file).then(() => { clearInterval(id); done(runs); });
      // Due again when it returns. After 150 runs it gives up, so that a loop that starves ends too.
      const until = performance.now() + 2;
      while (performance.now() < until);
      if (runs >= 150) clearInterval(id);
    }, 1);
  });
  assert.ok(read < 20, `the file was read after ${read} runs of the interval`);
});
