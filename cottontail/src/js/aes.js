// cottontail:crypto — AES-GCM for callers that can't wait for crypto.subtle. The same native function does the work.
//
// Never use an iv twice with one key: take 12 new random bytes for each message and store them with it.
import { native } from "cottontail:internal";
import { DOMException } from "cottontail:_events";

function bytesOf(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new TypeError("Expected a BufferSource");
}
function aesGcm(encrypt, key, iv, data, additionalData) {
  const input = [bytesOf(key), bytesOf(iv), bytesOf(data), additionalData === undefined ? null : bytesOf(additionalData)];
  try { return native.aesGcm(encrypt, ...input); }
  catch (e) { throw new DOMException(e?.message ?? String(e), "OperationError"); }
}

/** The ciphertext with the 16-byte tag at its end. The key has 16 or 32 bytes, the iv 12. */
export const aesGcmEncryptSync = (key, iv, data, additionalData) => aesGcm(true, key, iv, data, additionalData);
/** Throws when the key, the iv, the additional data or the ciphertext isn't the one that was used. */
export const aesGcmDecryptSync = (key, iv, data, additionalData) => aesGcm(false, key, iv, data, additionalData);
