// The few functions of node:buffer that server frameworks call. Bytes are plain Uint8Arrays.
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const binary = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

export const Buffer = {
	from(value: string | ArrayLike<number> | ArrayBuffer, encoding?: string): Uint8Array {
		if (typeof value !== "string") return new Uint8Array(value as ArrayBuffer);
		if (encoding === "base64") return binary(atob(value));
		if (encoding === "base64url") return binary(atob(value.replace(/-/g, "+").replace(/_/g, "/")));
		if (encoding === "hex") return Uint8Array.from(value.match(/../g) ?? [], (pair) => parseInt(pair, 16));
		if (encoding === "latin1" || encoding === "binary") return binary(value);
		return encoder.encode(value);
	},
	byteLength(value: string | ArrayBufferView | ArrayBuffer): number {
		return typeof value === "string" ? encoder.encode(value).length : value.byteLength;
	},
	concat(list: Uint8Array[]): Uint8Array {
		const out = new Uint8Array(list.reduce((n, part) => n + part.length, 0));
		let at = 0;
		for (const part of list) { out.set(part, at); at += part.length; }
		return out;
	},
	isBuffer(_value: unknown): boolean { return false; },
	toString(value: Uint8Array): string { return decoder.decode(value); },
};

export default { Buffer };
