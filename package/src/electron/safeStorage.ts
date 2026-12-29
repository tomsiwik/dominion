import { aesGcmDecryptSync, aesGcmEncryptSync } from "cottontail:crypto";
import { Secrets } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";

/** Marks what this file encrypted: "dmn1", 12 random bytes, then AES-256-GCM. */
const MARK = [100, 109, 110, 49], IV = 12;
const NAME = "electron.safeStorage.key";

/** The key is in the login keychain, under the app's own name. */
export function createSafeStorage(secrets: Pick<typeof Secrets, "get" | "add">) {
	/** Runs with the key, and wipes this copy of it. */
	function withKey<T>(make: boolean, run: (key: Uint8Array) => T): T {
		let got = secrets.get(NAME);
		if (got.status === "not_found" && make) {
			const fresh = crypto.getRandomValues(new Uint8Array(32)), status = secrets.add(NAME, fresh);
			if (status !== "ok" && status !== "exists") throw new Error(`The keychain refused the key (${status})`);
			fresh.fill(0);
			// Another process of the app may have been faster, and the first key stays.
			got = secrets.get(NAME);
		}
		if (got.status !== "ok") throw new Error(`The keychain has no key for this app (${got.status})`);
		try { return run(got.value); } finally { got.value.fill(0); }
	}
	function available(): boolean {
		const got = secrets.get(NAME);
		if (got.status === "ok") got.value.fill(0);
		return got.status === "ok" || got.status === "not_found";
	}
	function encryptString(text: string): Uint8Array {
		if (typeof text !== "string") throw new TypeError("plainText must be a string");
		const iv = crypto.getRandomValues(new Uint8Array(IV));
		const sealed = withKey(true, (key) => aesGcmEncryptSync(key, iv, new TextEncoder().encode(text)));
		const out = new Uint8Array(MARK.length + IV + sealed.length);
		out.set(MARK);
		out.set(iv, MARK.length);
		out.set(sealed, MARK.length + IV);
		return out;
	}
	function decryptString(data: Uint8Array): string {
		if (!(data instanceof Uint8Array) || !MARK.every((b, i) => data[i] === b)) throw new Error("Error while decrypting the ciphertext provided to safeStorage.decryptString. Ciphertext does not appear to be encrypted.");
		const at = MARK.length + IV;
		return new TextDecoder().decode(withKey(false, (key) => aesGcmDecryptSync(key, data.subarray(MARK.length, at), data.subarray(at))));
	}
	return {
		isEncryptionAvailable: available,
		isAsyncEncryptionAvailable: async (): Promise<boolean> => available(),
		encryptString, decryptString,
		encryptStringAsync: async (text: string): Promise<Uint8Array> => encryptString(text),
		decryptStringAsync: async (data: Uint8Array): Promise<{ shouldReEncrypt: boolean; result: string }> => ({ shouldReEncrypt: false, result: decryptString(data) }),
	};
}
export const safeStorage = complete(createSafeStorage(Secrets), "SafeStorage", []);
