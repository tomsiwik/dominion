// A Request always has a signal, as the standard says: servers call request.signal.throwIfAborted() without a check.
import { test, assert } from "../tests/harness.js";

test("a Request made without a signal has one that never aborts", () => {
  const request = new Request("http://localhost/");
  assert.ok(request.signal instanceof AbortSignal);
  assert.equal(request.signal.aborted, false);
  request.signal.throwIfAborted();
  assert.equal(request.signal, request.signal, "the same one each time");
  assert.ok(new Request(request).signal instanceof AbortSignal);
});

test("a Request keeps the signal it was given", () => {
  const control = new AbortController();
  const request = new Request("http://localhost/", { signal: control.signal });
  control.abort();
  assert.equal(request.signal.aborted, true);
});
