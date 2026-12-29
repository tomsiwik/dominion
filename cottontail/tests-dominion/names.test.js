// A name whose fifth byte is inside a character once ended the program: the check for "file:" cut the text there.
import { test, assert } from "../tests/harness.js";

test("a module name with a letter of two bytes at its fifth byte is found", async () => {
  assert.equal((await import("./aaé.js")).name, "aaé");
});

test("one that doesn't exist is an error to catch", async () => {
  let message = "";
  try { await import("./ooö-none.js"); } catch (error) { message = String(error.message); }
  assert.ok(message.includes("ooö-none.js"), message);
});
