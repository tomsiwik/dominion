// RSA private operations: keys with primes go through macOS, keys without them through our own arithmetic.
import { test, assert } from "../tests/harness.js";
const s = crypto.subtle, hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join("");
const data = new TextEncoder().encode("hello cottontail"), e = new Uint8Array([1, 0, 1]);
const withoutPrimes = ({ key_ops, p, q, dp, dq, qi, ...jwk }) => jwk;

test("both ways sign alike, for modulus lengths that do and do not fill their digits", async () => {
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  for (const modulusLength of [1024, 1032, 1048, 2048]) {
    const k = await s.generateKey({ ...alg, modulusLength, publicExponent: e }, true, ["sign", "verify"]);
    const own = await s.importKey("jwk", withoutPrimes(await s.exportKey("jwk", k.privateKey)), alg, false, ["sign"]);
    for (let i = 0; i < 8; i++) {
      const sig = await s.sign(alg.name, k.privateKey, data.subarray(i));
      assert.equal(sig.byteLength, modulusLength / 8);
      assert.equal(hex(sig), hex(await s.sign(alg.name, own, data.subarray(i))));
      assert.ok(await s.verify(alg.name, k.publicKey, sig, data.subarray(i)));
    }
  }
});

test("RSA-OAEP and RSA-PSS work both ways, and refuse alike", async () => {
  const alg = { name: "RSA-OAEP", hash: "SHA-256" };
  const k = await s.generateKey({ ...alg, modulusLength: 1024, publicExponent: e }, true, ["encrypt", "decrypt"]);
  const own = await s.importKey("jwk", withoutPrimes(await s.exportKey("jwk", k.privateKey)), alg, false, ["decrypt"]);
  const sealed = new Uint8Array(await s.encrypt(alg, k.publicKey, data));
  for (const key of [k.privateKey, own]) {
    assert.equal(hex(await s.decrypt(alg, key, sealed)), hex(data));
    for (const bad of [sealed.with(9, sealed[9] ^ 1), new Uint8Array(128), new Uint8Array(128).fill(255), sealed.subarray(1), new Uint8Array(0)]) {
      await assert.rejects(s.decrypt(alg, key, bad), { name: "OperationError" });
    }
  }
  const pss = { name: "RSA-PSS", hash: "SHA-256" }, params = { name: "RSA-PSS", saltLength: 32 };
  const p = await s.generateKey({ ...pss, modulusLength: 1024, publicExponent: e }, true, ["sign", "verify"]);
  const ownPss = await s.importKey("jwk", withoutPrimes(await s.exportKey("jwk", p.privateKey)), pss, false, ["sign"]);
  for (const key of [p.privateKey, ownPss]) for (let i = 0; i < 8; i++) assert.ok(await s.verify(params, p.publicKey, await s.sign(params, key, data), data));
});

test("many private operations at once give their own results", async () => {
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const k = await s.generateKey({ ...alg, modulusLength: 2048, publicExponent: e }, false, ["sign", "verify"]);
  const texts = Array.from({ length: 200 }, (_, i) => new Uint8Array([i]));
  const sigs = await Promise.all(texts.map(t => s.sign(alg.name, k.privateKey, t)));
  assert.ok((await Promise.all(sigs.map((sig, i) => s.verify(alg.name, k.publicKey, sig, texts[i])))).every(Boolean));
});

test("a key whose first prime is the shorter one, which macOS refuses, still signs", async () => {
  // A throwaway key and signature of node's.
  const jwk = {"kty":"RSA",
    "n":"AZjJBvU99n6AYrCyA3-PxgEbMyyoqYnrPMbl3wg1jhF2X2uextbnjvL8ifnXgv-vnk_YgJ2tRgLXcDtT19K7yZX1xlspC3dX90T6YzlYfQs3B0WYAF4vJZk__XlXvafhYcJu5t1iJSyxkyJxzNaRIjJLyR5MqLQNM-LyoXdgFWHt",
    "e":"AQAB",
    "d":"of_o1f-8U92lPskNQdxEZ-PTn_snVRT4fQpUHPi8WIdEwW2m9zvFFt6l_3E85P9ACfyO2-3zNOUUAS709Pqeo9nqNlZusI3GbX2glE6LblYLBY-o6o4EqGlp14zEQ5bWeTyaxgZifaSAO-lcQYt_4y1DsQJkuCOQg7rrdyiVfgE",
    "p":"-IoQQ_k853pj3DHV5-aYpHBnKP5GPmKtEN32STj7PO2ehiu1W8Hh47mKvfEpwWhUl8GFaKdd7-4unb8UuurHTQ",
    "q":"AaUOZZ65IhGi5PEbfMK3hKe1d9t8sJzUNQZfaep71taVpw16HXyLtGZV3NeJt4m6lrkgfiN3PODS-oRw-Prp9SE",
    "dp":"vjSS7CJTDOeqgrqU9GuSh84J9OJcCaRkxFLKCBGWnHNRbWcH3VgMssWtO13T0dMxYg5VNdlYV6VVgZ3ZlI7WxQ",
    "dq":"mMEAXPUNRxixtkcinAG4Pp-3PAmgiUTzd7xl0IvdBTyFvn3u9KA6cmX0GL39uBnZVJBVMsivbWEdQa86pMz8AQ",
    "qi":"zkngjIYfUjXfokK2JFBzg2xsoksnLOI8taqcTHzNUMpQxSe9e15QU4ylpl6z0YeiZH1o3_I9M_iWUCMWL8EUFA"};
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, key = await s.importKey("jwk", jwk, alg, false, ["sign"]);
  assert.equal(btoa(String.fromCharCode(...new Uint8Array(await s.sign(alg.name, key, new Uint8Array([120]))))), "AWJqqBz9pFXGBJiPkfURDBhck36m4X9WBHKsEmTt1DlUw2nemeBnhGboKLQgRUz0UUPo/VoVy9OjHo/chWcDWDc1j44qpxvLXr4/5zvHl9tmUUuXqPgf9w5awARBO6S+V9Vb3gj5nDuyW89GvZNIIgr3xMGsoSiWLS9H9Xom3ofg");
});
