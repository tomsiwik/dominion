// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// Encryption/Decryption for secure RPC
// Uses per-webview secret key set in window.__electrobunSecretKeyBytes

import "./globals.ts";

export function base64ToUint8Array(base64: string): Uint8Array {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

export function uint8ArrayToBase64(uint8Array: Uint8Array): string {
	let binary = "";
	// Bound argument count on every webview engine, including large RPC bursts.
	for (let i = 0; i < uint8Array.length; i += 0x8000) {
		binary += String.fromCharCode(...uint8Array.subarray(i, i + 0x8000));
	}
	return btoa(binary);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const buffer = new ArrayBuffer(bytes.byteLength);
	new Uint8Array(buffer).set(bytes);
	return buffer;
}

async function generateKeyFromBytes(rawKey: Uint8Array): Promise<CryptoKey> {
	return await window.crypto.subtle.importKey(
		"raw",
		toArrayBuffer(rawKey),
		{ name: "AES-GCM" },
		true,
		["encrypt", "decrypt"],
	);
}

/** The page's key, as one value. `cipherStep` is the only place it changes. */
export type Cipher =
	/** The key is being imported. A message that needs it waits. */
	| { is: "importing" }
	| { is: "ready"; key: CryptoKey }
	/** There is no key. Every message is refused, and the page's socket leaves them to the native bridge. */
	| { is: "failed"; why: unknown };
export type CipherEvent = { type: "imported"; key: CryptoKey } | { type: "failed"; why: unknown };

/** Every legal step: an import ends once. Any other pair changes nothing. */
export function cipherStep(was: Cipher, event: CipherEvent): Cipher {
	if (was.is !== "importing") return was;
	return event.type === "imported" ? { is: "ready", key: event.key } : { is: "failed", why: event.why };
}

export async function initEncryption(): Promise<void> {
	let cipher = { is: "importing" } as Cipher;
	const imported = generateKeyFromBytes(new Uint8Array(window.__electrobunSecretKeyBytes)).then(
		(key) => { cipher = cipherStep(cipher, { type: "imported", key }); },
		(why) => { cipher = cipherStep(cipher, { type: "failed", why }); },
	);
	/** The key, once the import has ended. */
	const keyOf = async (): Promise<CryptoKey> => {
		if (cipher.is === "importing") await imported;
		if (cipher.is === "ready") return cipher.key;
		throw (cipher as { why: unknown }).why;
	};

	const encryptString = async (
		plaintext: string,
	): Promise<{ encryptedData: string; iv: string; tag: string }> => {
		const encoder = new TextEncoder();
		const encodedText = encoder.encode(plaintext);
		const iv = window.crypto.getRandomValues(new Uint8Array(12));
		const encryptedBuffer = await window.crypto.subtle.encrypt(
			{ name: "AES-GCM", iv: toArrayBuffer(iv) },
			await keyOf(),
			toArrayBuffer(encodedText),
		);

		// Split the tag (last 16 bytes) from the ciphertext
		const encryptedData = new Uint8Array(encryptedBuffer.slice(0, -16));
		const tag = new Uint8Array(encryptedBuffer.slice(-16));

		return {
			encryptedData: uint8ArrayToBase64(encryptedData),
			iv: uint8ArrayToBase64(iv),
			tag: uint8ArrayToBase64(tag),
		};
	};

	const decryptString = async (
		encryptedDataB64: string,
		ivB64: string,
		tagB64: string,
	): Promise<string> => {
		const encryptedData = base64ToUint8Array(encryptedDataB64);
		const iv = base64ToUint8Array(ivB64);
		const tag = base64ToUint8Array(tagB64);

		// Combine encrypted data and tag to match the format expected by SubtleCrypto
		const combinedData = new Uint8Array(encryptedData.length + tag.length);
		combinedData.set(encryptedData);
		combinedData.set(tag, encryptedData.length);

		const decryptedBuffer = await window.crypto.subtle.decrypt(
			{ name: "AES-GCM", iv: toArrayBuffer(iv) },
			await keyOf(),
			toArrayBuffer(combinedData),
		);

		const decoder = new TextDecoder();
		return decoder.decode(decryptedBuffer);
	};

	// Set before the key is there: a frame from the host that comes first waits for the key and is not lost.
	window.__electrobun_encrypt = encryptString;
	window.__electrobun_decrypt = decryptString;
	// Rejects when there is no key, as it always did.
	await keyOf();
}
