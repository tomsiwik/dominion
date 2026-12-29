import { existsSync } from "cottontail:fs";
import { NativeImage as Pixels } from "../sdks/main/core/NativeImage.ts";
import { DesktopError } from "../sdks/main/proc/windowDisplay.ts";
import { complete } from "./base.ts";
import { unsupported } from "./unsupported.ts";

type Size = { width: number; height: number };
/** Rows from the top, RGBA, not premultiplied. */
interface Representation { scale: number; width: number; height: number; rgba: Uint8Array }
type Scaled = { scaleFactor?: number };

/** Core's images live until released, so each is made for one step only. */
function using<T>(make: () => Pixels, run: (p: Pixels) => T): T {
	const p = make();
	try { return run(p); } finally { p.release(); }
}
const pixels = (r: Representation) => Pixels.fromRGBA(r.rgba, r.width, r.height);
const read = (p: Pixels, scale: number): Representation => { const { width, height } = p.info(); return { scale, width, height, rgba: p.copy("rgba") }; };

/** Electron's bitmaps are BGRA and premultiplied. */
function toBGRA(rgba: Uint8Array): Uint8Array {
	const out = new Uint8Array(rgba.length);
	for (let i = 0; i < out.length; i += 4) {
		const a = rgba[i + 3]!;
		for (let c = 0; c < 3; c++) out[i + c] = Math.round(rgba[i + 2 - c]! * a / 255);
		out[i + 3] = a;
	}
	return out;
}
function fromBGRA(bgra: Uint8Array): Uint8Array {
	const out = new Uint8Array(bgra.length);
	for (let i = 0; i < out.length; i += 4) {
		const a = bgra[i + 3]!;
		for (let c = 0; c < 3; c++) out[i + c] = a ? Math.min(255, Math.round(bgra[i + 2 - c]! * 255 / a)) : 0;
		out[i + 3] = a;
	}
	return out;
}
/** Undefined when the bytes hold no picture. */
function decode(bytes: Uint8Array, scale: number, maxEdge = 0): Representation | undefined {
	if (!bytes.length) return;
	try { return using(() => Pixels.decode(new Uint8Array(bytes), { maxEdge }), (p) => read(p, scale)); }
	catch (error) {
		if (error instanceof DesktopError && (error.status === "failed" || error.status === "invalid_argument")) return;
		throw error;
	}
}
function base64(bytes: Uint8Array): string {
	let text = "";
	for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(text);
}
function fromDataURL(url: string): Uint8Array | undefined {
	const m = /^data:[^,]*;base64,(.*)$/s.exec(url);
	try { return m ? Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0)) : undefined; } catch { return; }
}

export class NativeImage {
	/** The smallest scale first. */
	#all: Representation[] = [];
	#template = false;

	static #of(all: (Representation | undefined)[], template = false): NativeImage {
		const image = new NativeImage();
		image.#all = all.filter((r) => r !== undefined).sort((a, b) => a.scale - b.scale);
		image.#template = template;
		return image;
	}
	/** The representation for a scale factor: the nearest one that is large enough, or the largest. */
	#at(scale = 1): Representation | undefined { return this.#all.find((r) => r.scale >= scale - 0.01) ?? this.#all.at(-1); }

	isEmpty(): boolean { return !this.#all.length; }
	getSize(scale?: number): Size {
		const r = this.#at(scale);
		return r ? { width: Math.round(r.width / r.scale), height: Math.round(r.height / r.scale) } : { width: 0, height: 0 };
	}
	getAspectRatio(scale?: number): number { const { width, height } = this.getSize(scale); return height ? width / height : 1; }
	getScaleFactors(): number[] { return this.isEmpty() ? [1] : this.#all.map((r) => r.scale); }
	toPNG(o: Scaled = {}): Uint8Array { const r = this.#at(o.scaleFactor); return r ? using(() => pixels(r), (p) => p.copy("png")) : new Uint8Array(0); }
	toJPEG(quality: number): Uint8Array {
		const r = this.#at();
		return r ? using(() => pixels(r), (p) => p.copy("jpeg", Math.min(100, Math.max(1, Math.round(quality))))) : new Uint8Array(0);
	}
	toBitmap(o: Scaled = {}): Uint8Array { const r = this.#at(o.scaleFactor); return r ? toBGRA(r.rgba) : new Uint8Array(0); }
	getBitmap(o?: Scaled): Uint8Array { return this.toBitmap(o); }
	toDataURL(o?: Scaled): string { return `data:image/png;base64,${base64(this.toPNG(o))}`; }
	setTemplateImage(on: boolean): void { this.#template = !!on; }
	isTemplateImage(): boolean { return this.#template; }
	get isMacTemplateImage(): boolean { return this.#template; }
	set isMacTemplateImage(on: boolean) { this.#template = !!on; }

	resize(o: { width?: number; height?: number; quality?: string }): NativeImage {
		const from = this.getSize();
		if (this.isEmpty()) return new NativeImage();
		const width = o.width ?? (o.height === undefined ? from.width : o.height / from.height * from.width), height = o.height ?? width / from.width * from.height;
		const size = (n: number, r: Representation) => Math.max(1, Math.round(n * r.scale));
		return NativeImage.#of(this.#all.map((r) => using(() => pixels(r), (p) => using(() => p.resize(size(width, r), size(height, r)), (q) => read(q, r.scale)))), this.#template);
	}
	crop(r: { x: number; y: number; width: number; height: number }): NativeImage {
		return NativeImage.#of(this.#all.map((i) => {
			const x = Math.max(0, Math.round(r.x * i.scale)), y = Math.max(0, Math.round(r.y * i.scale));
			const width = Math.min(Math.round(r.width * i.scale), i.width - x), height = Math.min(Math.round(r.height * i.scale), i.height - y);
			return width > 0 && height > 0 ? using(() => pixels(i), (p) => using(() => p.crop(x, y, width, height), (q) => read(q, i.scale))) : undefined;
		}), this.#template);
	}
	addRepresentation(o: { scaleFactor?: number; width?: number; height?: number; buffer?: Uint8Array; dataURL?: string }): void {
		const bytes = o.buffer ?? (o.dataURL === undefined ? undefined : fromDataURL(o.dataURL));
		const added = bytes && NativeImage.createFromBuffer(bytes, o).#all[0];
		if (!added) return;
		this.#all = [...this.#all.filter((r) => r.scale !== added.scale), added].sort((a, b) => a.scale - b.scale);
	}
	/** The best picture for the menu bar, as core takes it. The caller releases it. */
	pixels(): Pixels {
		const r = this.#at(2);
		if (!r) throw new Error("The image is empty");
		return Pixels.fromRGBA(r.rgba, r.width, r.height, Math.round(r.scale * 1000));
	}

	static createEmpty(): NativeImage { return new NativeImage(); }
	static createFromPath(path: string): NativeImage {
		if (typeof path !== "string") throw new TypeError("path must be a string");
		const [, stem, ext] = /^(.*?)(\.[^./]*)?$/s.exec(path)!, all: (Representation | undefined)[] = [];
		const load = (name: string, scale: number) => { if (existsSync(name)) all.push(using(() => Pixels.fromFile(name), (p) => read(p, scale))); };
		const own = /@(\d(?:\.\d+)?)x$/.exec(stem!);
		try {
			load(path, own ? Number(own[1]) : 1);
			if (!own) for (const s of [2, 3]) load(`${stem}@${s}x${ext ?? ""}`, s);
		} catch (error) {
			// Not a picture.
			if (!(error instanceof DesktopError) || (error.status !== "failed" && error.status !== "invalid_argument")) throw error;
		}
		return NativeImage.#of(all, /Template(@\dx)?$/.test(stem!));
	}
	static createFromBuffer(buffer: Uint8Array, o: { width?: number; height?: number; scaleFactor?: number } = {}): NativeImage {
		if (!(buffer instanceof Uint8Array)) throw new TypeError("buffer must be a node Buffer");
		// With a size it may be a bitmap.
		if (o.width && o.height && buffer.length === o.width * o.height * 4) return NativeImage.createFromBitmap(buffer, o as Size);
		return NativeImage.#of([decode(buffer, o.scaleFactor ?? 1)]);
	}
	static createFromBitmap(buffer: Uint8Array, o: { width: number; height: number; scaleFactor?: number }): NativeImage {
		if (!(buffer instanceof Uint8Array)) throw new TypeError("buffer must be a node Buffer");
		if (!buffer.length || buffer.length !== o.width * o.height * 4) throw new Error("invalid buffer size");
		return NativeImage.#of([{ scale: o.scaleFactor ?? 1, width: o.width, height: o.height, rgba: fromBGRA(buffer) }]);
	}
	/** From core's own pixels, such as a picture of the screen. */
	static fromRGBA(rgba: Uint8Array, width: number, height: number, scale = 1): NativeImage { return NativeImage.#of([{ scale, width, height, rgba }]); }
	static createFromDataURL(url: string): NativeImage {
		const bytes = fromDataURL(url);
		return bytes ? NativeImage.createFromBuffer(bytes) : new NativeImage();
	}
	/** Only for pictures. Electron also asks Quick Look about other files. */
	static async createThumbnailFromPath(path: string, size: Size): Promise<NativeImage> {
		if (!(size?.width > 0 && size?.height > 0)) throw new Error("size must not be empty");
		if (!existsSync(path)) throw new Error("unable to retrieve thumbnail preview image for the given path");
		const image = NativeImage.createFromPath(path);
		if (image.isEmpty()) unsupported("nativeImage.createThumbnailFromPath", "the file isn't a picture");
		const from = image.getSize(), by = Math.min(size.width / from.width, size.height / from.height, 1);
		return by === 1 ? image : image.resize({ width: Math.max(1, Math.round(from.width * by)), height: Math.max(1, Math.round(from.height * by)) });
	}
}
complete(NativeImage, "NativeImage", [], true);
export const nativeImage = NativeImage;

/** An image where an API takes a path too. Throws for a path that holds no image, as Electron does. */
export function toImage(v: unknown, what = "image"): NativeImage {
	if (v instanceof NativeImage) return v;
	if (typeof v !== "string") throw new TypeError(`${what} must be a NativeImage or a path`);
	const image = NativeImage.createFromPath(v);
	if (image.isEmpty()) throw new Error(`Failed to load image from path '${v}'`);
	return image;
}
