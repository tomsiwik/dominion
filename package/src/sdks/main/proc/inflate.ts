// The text of a zlib stream (RFC 1950 and 1951), for PNG files. Cottontail has no zlib module.

const lengths = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const lengthBits = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const distances = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

type Codes = { count: Uint16Array; symbol: Uint16Array };
function codes(sizes: ArrayLike<number>): Codes {
	const count = new Uint16Array(16);
	for (let i = 0; i < sizes.length; i++) count[sizes[i]!]!++;
	count[0] = 0;
	const at = new Uint16Array(16);
	for (let i = 1; i < 16; i++) at[i] = at[i - 1]! + count[i - 1]!;
	const symbol = new Uint16Array(sizes.length);
	for (let i = 0; i < sizes.length; i++) if (sizes[i]) symbol[at[sizes[i]!]!++] = i;
	return { count, symbol };
}

const fixed = [
	codes(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))),
	codes(new Uint8Array(30).fill(5)),
] as const;

/** Throws when the stream is damaged, or its text isn't `size` bytes long. */
export function inflateZlib(data: Uint8Array, size: number): Uint8Array {
	const bad = () => new Error("Invalid compressed data");
	if (data.length < 2 || (data[0]! & 15) !== 8 || ((data[0]! << 8) | data[1]!) % 31 || data[1]! & 32) throw bad();
	const out = new Uint8Array(size);
	let at = 2, to = 0, hold = 0, held = 0;
	const bits = (n: number): number => {
		while (held < n) {
			if (at >= data.length) throw bad();
			hold |= data[at++]! << held;
			held += 8;
		}
		const v = hold & ((1 << n) - 1);
		hold >>>= n;
		held -= n;
		return v;
	};
	const next = ({ count, symbol }: Codes): number => {
		let code = 0, first = 0, index = 0;
		for (let n = 1; n < 16; n++) {
			code |= bits(1);
			const c = count[n]!;
			if (code - first < c) return symbol[index + code - first]!;
			index += c;
			first = (first + c) << 1;
			code <<= 1;
		}
		throw bad();
	};
	for (let last = 0; !last;) {
		last = bits(1);
		const kind = bits(2);
		if (kind === 3) throw bad();
		if (kind === 0) {
			hold = held = 0;
			const n = data[at]! | (data[at + 1]! << 8);
			if (at + 4 > data.length || (n ^ 0xffff) !== (data[at + 2]! | (data[at + 3]! << 8)) || at + 4 + n > data.length || to + n > size) throw bad();
			out.set(data.subarray(at + 4, at + 4 + n), to);
			at += 4 + n;
			to += n;
			continue;
		}
		let [literals, far]: readonly Codes[] = fixed;
		if (kind === 2) {
			const n = bits(5) + 257, m = bits(5) + 1, k = bits(4) + 4;
			const small = new Uint8Array(19);
			for (let i = 0; i < k; i++) small[order[i]!] = bits(3);
			const table = codes(small), sizes = new Uint8Array(n + m);
			for (let i = 0; i < n + m;) {
				const s = next(table);
				if (s < 16) { sizes[i++] = s; continue; }
				if (s === 16 && !i) throw bad();
				const v = s === 16 ? sizes[i - 1]! : 0, times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
				if (i + times > n + m) throw bad();
				sizes.fill(v, i, i + times);
				i += times;
			}
			literals = codes(sizes.subarray(0, n));
			far = codes(sizes.subarray(n));
		}
		for (;;) {
			const s = next(literals!);
			if (s === 256) break;
			if (s < 256) {
				if (to >= size) throw bad();
				out[to++] = s;
				continue;
			}
			if (s > 285) throw bad();
			const n = lengths[s - 257]! + bits(lengthBits[s - 257]!), d = next(far!);
			if (d > 29) throw bad();
			const back = distances[d]! + bits(d < 4 ? 0 : (d >> 1) - 1);
			if (back > to || to + n > size) throw bad();
			for (let i = 0; i < n; i++, to++) out[to] = out[to - back]!;
		}
	}
	if (to !== size) throw bad();
	return out;
}
