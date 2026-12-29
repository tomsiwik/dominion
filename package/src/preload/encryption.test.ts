// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { expect, test } from "../sdks/main/__tests__/expect.ts";
import { base64ToUint8Array, cipherStep, initEncryption, uint8ArrayToBase64, type Cipher } from "./encryption.ts";

/** RFC 4648, one bit group at a time. */
function encode(bytes: Uint8Array): string {
  const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const left = bytes.length - i;
    out.push(digits[n >> 18]!, digits[(n >> 12) & 63]!, left > 1 ? digits[(n >> 6) & 63]! : "=", left > 2 ? digits[n & 63]! : "=");
  }
  return out.join("");
}

test("RPC base64 agrees with an independent codec across chunk boundaries", () => {
  for (const length of [0, 1, 2, 3, 255, 32767, 32768, 32769, 65535, 65536, 200000]) {
    const backing = Uint8Array.from({ length: length + 13 }, (_, index) => (index * 31 + 17) & 255);
    const bytes = backing.subarray(7, 7 + length);
    const expected = encode(bytes);
    expect(uint8ArrayToBase64(bytes)).toBe(expected);
    expect(base64ToUint8Array(expected)).toEqual(bytes);
  }
  expect(() => base64ToUint8Array("not base64 !")).toThrow();
});

const importing: Cipher = { is: "importing" };
const someKey = {} as CryptoKey;

test("the page's key goes from importing to ready or failed, once", () => {
  const ready = cipherStep(importing, { type: "imported", key: someKey });
  expect(ready).toEqual({ is: "ready", key: someKey });
  const failed = cipherStep(importing, { type: "failed", why: "no key" });
  expect(failed).toEqual({ is: "failed", why: "no key" });
  // An import that has ended stays what it is.
  expect(cipherStep(ready, { type: "failed", why: "late" })).toBe(ready);
  expect(cipherStep(ready, { type: "imported", key: {} as CryptoKey })).toBe(ready);
  expect(cipherStep(failed, { type: "imported", key: someKey })).toBe(failed);
  expect(cipherStep(failed, { type: "failed", why: "again" })).toBe(failed);
});

/** A window whose key import ends when the test says so. The "cipher" turns the bytes around. */
function pageWithKey() {
  let end!: { resolve(key: CryptoKey): void; reject(why: unknown): void };
  const used: unknown[] = [];
  const turn = (data: ArrayBuffer) => new Uint8Array(data).reverse().buffer;
  const page = {
    __electrobunSecretKeyBytes: [1, 2, 3],
    crypto: {
      getRandomValues: (bytes: Uint8Array) => bytes,
      subtle: {
        importKey: () => new Promise<CryptoKey>((resolve, reject) => { end = { resolve, reject }; }),
        // 16 more bytes stand for the tag.
        encrypt: async (_how: unknown, key: unknown, data: ArrayBuffer) => {
          used.push(key);
          const out = new Uint8Array(data.byteLength + 16);
          out.set(new Uint8Array(turn(data)));
          return out.buffer;
        },
        decrypt: async (_how: unknown, key: unknown, data: ArrayBuffer) => { used.push(key); return turn(data.slice(0, -16)); },
      },
    },
  } as any;
  return { page, used, end: () => end };
}

async function inPage<T>(page: unknown, run: () => Promise<T>): Promise<T> {
  const before = globalThis.window;
  globalThis.window = page as Window & typeof globalThis;
  try { return await run(); } finally { globalThis.window = before; }
}

test("a frame that comes before the key is imported waits for the key", async () => {
  const { page, used, end } = pageWithKey();
  await inPage(page, async () => {
    const started = initEncryption();
    // Both are there at once, so the socket's reader has something to call.
    expect(typeof page.__electrobun_decrypt).toBe("function");
    expect(typeof page.__electrobun_encrypt).toBe("function");
    const early = page.__electrobun_encrypt("abc");
    let settled = false;
    void early.then(() => { settled = true; });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    end().resolve(someKey);
    await started;
    const packet = await early;
    expect(used).toEqual([someKey]);
    expect(await page.__electrobun_decrypt(packet.encryptedData, packet.iv, packet.tag)).toBe("abc");
  });
});

test("without a key every message is refused, early or late", async () => {
  const { page, end } = pageWithKey();
  await inPage(page, async () => {
    const started = initEncryption();
    const early = page.__electrobun_encrypt("abc");
    end().reject(new Error("no key"));
    let why: unknown;
    await started.catch((error) => { why = error; });
    expect((why as Error).message).toBe("no key");
    await early.then(() => { why = undefined; }, (error: unknown) => { why = error; });
    expect((why as Error).message).toBe("no key");
    await page.__electrobun_decrypt("", "", "").then(() => { why = undefined; }, (error: unknown) => { why = `late: ${(error as Error).message}`; });
    expect(why).toBe("late: no key");
  });
});
