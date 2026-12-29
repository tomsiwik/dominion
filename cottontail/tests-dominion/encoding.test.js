// encodeInto has a short way for text that fits and a slow one for text that doesn't. Both give what the standard says.
import { test, assert } from "../tests/harness.js";
const into = (text, room) => { const dest = new Uint8Array(room).fill(1), r = new TextEncoder().encodeInto(text, dest); return { ...r, bytes: [...dest] }; };

test("encodeInto of text that fits writes all of it and leaves the rest alone", () => {
  assert.deepEqual(into("ab", 4), { read: 2, written: 2, bytes: [97, 98, 1, 1] });
  assert.deepEqual(into("aé🌍", 7), { read: 4, written: 7, bytes: [97, 195, 169, 240, 159, 140, 141] });
  assert.deepEqual(into("", 2), { read: 0, written: 0, bytes: [1, 1] });
  assert.deepEqual(into("\ud800a\udc00", 8), { read: 3, written: 7, bytes: [239, 191, 189, 97, 239, 191, 189, 1] });
});

test("encodeInto of text that doesn't fit stops before the first character without room", () => {
  assert.deepEqual(into("aé🌍", 6), { read: 2, written: 3, bytes: [97, 195, 169, 1, 1, 1] });
  assert.deepEqual(into("é", 1), { read: 0, written: 0, bytes: [1] });
  assert.deepEqual(into("abc", 0), { read: 0, written: 0, bytes: [] });
});

test("encodeInto writes into a view at its own offset", () => {
  const all = new Uint8Array(6).fill(1);
  assert.deepEqual(new TextEncoder().encodeInto("hé", all.subarray(2)), { read: 2, written: 3 });
  assert.deepEqual([...all], [1, 1, 104, 195, 169, 1]);
});

// A decoder is between two texts, or in the middle of one that comes in pieces. Then it carries the bytes of a character
// that is not whole yet, and knows that the beginning is past.
const bytes = (...b) => new Uint8Array(b);

test("a decoder carries half a character and the beginning that is over from piece to piece, and nothing after the last", () => {
  const d = new TextDecoder();
  assert.equal(d.decode(bytes(0xef, 0xbb, 0xbf, 0x61, 0xe2, 0x82), { stream: true }), "a");
  assert.equal(d.decode(bytes(0xac, 0xef, 0xbb, 0xbf), { stream: true }), "€\ufeff", "a mark in the middle is text");
  assert.equal(d.decode(bytes(0xe2)), "\ufffd", "the last piece ends the text, whole or not");
  assert.equal(d.decode(bytes(0xef, 0xbb, 0xbf, 0x62)), "b", "the next text has a beginning again");
  assert.equal(d.decode(bytes(0x82, 0xac)), "\ufffd\ufffd", "and nothing is left of the one before");
  assert.equal(d.decode(bytes(), { stream: true }), "");
  assert.equal(d.decode(bytes(0xef, 0xbb, 0xbf, 0x63)), "c", "an empty piece is not a beginning");
});

test("bytes that a fatal decoder refuses end the text: the next one starts afresh", () => {
  const d = new TextDecoder("utf-8", { fatal: true });
  assert.equal(d.decode(bytes(0xef, 0xbb, 0xbf, 0x61, 0xe2), { stream: true }), "a");
  assert.throws(() => d.decode(bytes(0xff)), TypeError);
  assert.equal(d.decode(bytes(0xef, 0xbb, 0xbf, 0x62)), "b");
  assert.equal(d.decode(bytes(0x61, 0xe2), { stream: true }), "a");
  assert.throws(() => d.decode(bytes(0xff, 0xe2, 0x82), { stream: true }), TypeError);
  assert.equal(d.decode(bytes(0xef, 0xbb, 0xbf, 0x64)), "d");
});
