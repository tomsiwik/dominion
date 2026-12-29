// Dominion's own tests of cottontail's cryptography. The folder `tests` is upstream's and stays as it is.
// Run: cottontail tests-dominion/hostile-keys.test.js
import { test, assert } from "../tests/harness.js";
import { readFile } from "cottontail:fs";

const fixture = name => readFile(new URL(`../tests/fixtures/keys/${name}`, import.meta.url).pathname);
const s = crypto.subtle;

// ---- hostile keys: each differs in one place from a key that is accepted

const cat = (...parts) => new Uint8Array(parts.flatMap(p => [...p]));
const der = (tag, ...parts) => {
  const c = cat(...parts), n = c.length;
  return cat([tag], n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255], c);
};
const int = (...bytes) => der(2, bytes);
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const b64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
const unb64u = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const refused = (what, ...args) => assert.rejects(s.importKey(...args), { name: "DataError" }, what);

test("RSA import refuses malformed and inconsistent keys", async () => {
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const pub = await s.exportKey("jwk", await s.importKey("spki", await fixture("rsa.spki.der"), alg, true, ["verify"]));
  const n = unb64u(pub.n), id = der(0x30, unhex("06092a864886f70d010101"), [5, 0]), e = int(1, 0, 1), N = int(0, ...n);
  const spki = (body, end = []) => der(0x30, id, der(3, [0], der(0x30, body)), end);
  await s.importKey("spki", spki(cat(N, e)), alg, true, ["verify"]);
  for (const [what, body, end] of [
    ["negative modulus", cat(int(...n), e)], ["padded modulus", cat(int(0, 0, ...n), e)], ["empty exponent", cat(N, int())],
    ["exponent 0", cat(N, int(0))], ["exponent 1", cat(N, int(1))], ["even exponent", cat(N, int(1, 0, 0))], ["negative exponent", cat(N, int(0x81))],
    ["exponent of 257 bits", cat(N, int(1, ...new Uint8Array(31), 1))], ["third integer", cat(N, e, e)], ["third item", cat(N, e), [5, 0]],
    ["modulus of 8200 bits", cat(int(0, 255, ...new Uint8Array(1023), 1), e)],
  ]) await refused(what, "spki", spki(body, end), alg, true, ["verify"]);
  for (const bad of ["", "AA", "AQ"]) await refused("exponent " + bad, "jwk", { ...pub, e: bad }, alg, true, ["verify"]);
  // A length in more bytes than it needs.
  const good = spki(cat(N, e));
  await refused("long length", "spki", cat([0x30, 0x83, 0], good.subarray(2)), alg, true, ["verify"]);

  const file = await fixture("rsa.pkcs8.der"), jwk = await s.exportKey("jwk", await s.importKey("pkcs8", file, alg, true, ["sign"]));
  delete jwk.key_ops;
  for (const patch of [{ d: "AA" }, { d: jwk.n }, { d: "Aw" }, { p: jwk.q }, { p: "AQ" }, { p: "" }, { dp: jwk.dq }, { dq: jwk.dp }, { qi: jwk.p }, { p: undefined }, { oth: [] }]) {
    await refused(JSON.stringify(patch).slice(0, 20), "jwk", { ...jwk, ...patch }, alg, true, ["sign"]);
  }
  const version = file.slice();
  version[6] = 7;
  await refused("pkcs8 version", "pkcs8", version, alg, true, ["sign"]);
  await assert.rejects(s.generateKey({ ...alg, modulusLength: 1024, publicExponent: cat([1], new Uint8Array(31), [1]) }, true, ["sign"]), { name: "OperationError" });
});

test("EC, Ed25519 and post-quantum import refuse halves that do not match", async () => {
  const p256 = { name: "ECDSA", namedCurve: "P-256" }, id = unhex("301306072a8648ce3d020106082a8648ce3d030107");
  const pair = async name => new Uint8Array(await s.exportKey("raw", await s.importKey("spki", await fixture(name), p256, true, ["verify"])));
  const other = await pair("p256-peer.spki.der"), mine = await pair("p256.spki.der");
  const d = unb64u((await s.exportKey("jwk", await s.importKey("pkcs8", await fixture("p256.pkcs8.der"), p256, true, ["sign"]))).d);
  const key = (version, ...more) => der(0x30, int(0), id, der(4, der(0x30, int(version), der(4, d), ...more)));
  for (const more of [[], [der(0xa1, der(3, [0], mine))], [der(0xa0, unhex("06082a8648ce3d030107"))]]) await s.importKey("pkcs8", key(1, ...more), p256, true, ["sign"]);
  await refused("other public key", "pkcs8", key(1, der(0xa1, der(3, [0], other))), p256, true, ["sign"]);
  await refused("other curve", "pkcs8", key(1, der(0xa0, unhex("06052b81040022"))), p256, true, ["sign"]);
  await refused("EC key version", "pkcs8", key(2), p256, true, ["sign"]);

  const ed = (pub) => der(0x30, int(1), der(0x30, unhex("06032b6570")), der(4, der(4, new Uint8Array(32))), der(0x81, [0], pub));
  await s.importKey("pkcs8", ed(unhex("3b6a27bcceb6a42d62a3a8d02a6f0d73653215771de243a63ac048a18b59da29")), "Ed25519", true, ["sign"]);
  await refused("Ed25519 public key", "pkcs8", ed(new Uint8Array(32)), "Ed25519", true, ["sign"]);

  for (const [name, size, usage] of [["ML-DSA-44", 1312, "verify"], ["ML-DSA-65", 1952, "verify"], ["ML-DSA-87", 2592, "verify"], ["ML-KEM-512", 800, "encapsulateBits"], ["ML-KEM-768", 1184, "encapsulateBits"], ["ML-KEM-1024", 1568, "encapsulateBits"]]) {
    await s.importKey("raw-public", new Uint8Array(size), name, true, [usage]);
    for (const wrong of [0, size - 1, size + 1]) await refused(name, "raw-public", new Uint8Array(wrong), name, true, [usage]);
  }
  const both = (...items) => der(0x30, int(0), der(0x30, unhex("0609608648016503040312")), der(4, der(0x30, ...items)));
  await refused("another expanded key", "pkcs8", both(der(4, new Uint8Array(32)), der(4, new Uint8Array(4032))), "ML-DSA-65", true, ["sign"]);
  await refused("short expanded key", "pkcs8", both(der(4, new Uint8Array(32)), der(4, [1])), "ML-DSA-65", true, ["sign"]);
});

test("deeply nested DER is refused before it uses the stack", async () => {
  let size = 0;
  const heads = [];
  for (let i = 0; i < 100000; i++) { const h = [...der(0x30, new Uint8Array(0))].slice(0, 1).concat(size < 128 ? [size] : size < 256 ? [0x81, size] : size < 65536 ? [0x82, size >> 8, size & 255] : [0x83, size >> 16, (size >> 8) & 255, size & 255]); heads.push(h); size += h.length; }
  const nested = new Uint8Array(size);
  let at = 0;
  for (const h of heads.reverse()) { nested.set(h, at); at += h.length; }
  await refused("nested", "spki", nested, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
});
