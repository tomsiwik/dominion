// The globals that load their module when they are first used.
import { test, assert } from "../tests/harness.js";
import { run, execPath } from "cottontail:process";

/** What a fresh program prints for `code`. */
async function fresh(code) {
  const result = await run([execPath, "-e", code], { timeout: 10000 });
  assert.equal(result.code, 0, result.stderr);
  return result.stdout.trim();
}

test("a global that a script defined or deleted itself is not put back when its module loads", async () => {
  assert.equal(await fresh(`
    Object.defineProperty(globalThis, "File", { value: 1, configurable: true, writable: true });
    delete globalThis.FormData;
    Request = 2;
    Blob;
    console.log(File, "FormData" in globalThis, Request, typeof Blob, typeof Headers);
  `), "1 false 2 function function");
});

test("a global waits for its module, is then a plain value, and stays what a script makes of it", async () => {
  assert.equal(await fresh(`
    const kind = name => "get" in Object.getOwnPropertyDescriptor(globalThis, name) ? "waits" : "value";
    const before = [kind("Response"), kind("URL")];
    const first = Response;
    const loaded = [kind("Response"), kind("Headers"), kind("URL")];
    Response = 3;
    Headers;
    console.log(before, loaded, typeof first, Response, kind("Response"));
  `), "[ 'waits', 'waits' ] [ 'value', 'value', 'waits' ] function 3 value");
});
