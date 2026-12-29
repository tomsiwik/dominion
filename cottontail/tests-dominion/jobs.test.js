// Work on other threads: more of it than there are threads.
import { test, assert } from "../tests/harness.js";
import { stat, readFile } from "cottontail:fs";

test("more jobs than threads all come back, round after round", async () => {
  const path = import.meta.filename;
  for (let round = 0; round < 40; round++) {
    const jobs = [];
    for (let i = 0; i < 40; i++) jobs.push(i % 2 ? stat(path) : readFile(path));
    const done = await Promise.race([Promise.all(jobs), new Promise(resolve => setTimeout(() => resolve(null), 5000))]);
    assert.ok(done, `round ${round}: a job never came back`);
    assert.equal(done.length, 40);
  }
});

test("a job that fails gives its place back", async () => {
  const failed = await Promise.all(Array.from({ length: 40 }, (_, i) => readFile(`/nonexistent/${i}`).then(() => "read", () => "failed")));
  assert.deepEqual([...new Set(failed)], ["failed"]);
  assert.ok((await readFile(import.meta.filename)).length > 0);
});
