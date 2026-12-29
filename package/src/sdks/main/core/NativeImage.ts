// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { readFileSync, statSync } from "cottontail:fs";
import { isAbsolute } from "cottontail:path";
import { attempt, attemptBytes, type Failed } from "../proc/answers.ts";
import { bytes, call, status } from "../proc/core.ts";
import { DesktopError } from "../proc/windowDisplay.ts";

export type NativeImageFormat = "rgba" | "png" | "jpeg";
export type NativeImageInfo = {
	/** Physical pixels. */
	width: number;
	height: number;
	/** Thousandths. 1000 is 1x, 2000 is 2x. */
	scale: number;
};
export type NativeImageDecodeOptions = {
	/** Maximum thumbnail edge in pixels. Zero keeps full size. Never enlarges. */
	maxEdge?: number;
	/** Scale metadata in thousandths. Defaults to 1000. */
	scale?: number;
};

const maxEncoded = 32 * 1024 * 1024;
const maxPixels = 16 * 1024 * 1024;
const owner = Symbol("NativeImage");
const handles = new WeakMap<NativeImage, number>();

function handle(image: NativeImage): number {
	const id = handles.get(image);
	if (!id) throw new DesktopError("invalid_handle");
	return id;
}

/** Not in Electrobun: the id that a menu item's `iconImage` and setTrayPressedImage take. */
export const nativeImageId = handle;

/** The value of an answer, or a DesktopError. */
function value<T>(answer: { status: "ok"; value: T } | Failed): T {
	if (answer.status !== "ok") throw new DesktopError(answer.status);
	return answer.value;
}
function check(result: ReturnType<typeof status>) {
	if (result !== "ok") throw new DesktopError(result);
}
/** Create and decode answer the new id as text. */
const idFrom = (run: () => Uint8Array) => Number(new TextDecoder().decode(value(attemptBytes(run))));

function integer(value: number, min: number, max: number) {
	return Number.isInteger(value) && value >= min && value <= max;
}

function dimensions(w: number, h: number) {
	return integer(w, 1, 8192) && integer(h, 1, 8192) && w * h <= maxPixels;
}

function readFile(path: string): Uint8Array {
	if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0")) throw new DesktopError("invalid_argument");
	try {
		// Reading a pipe or a device could wait forever.
		const stat = statSync(path);
		if (!stat.isFile() || !integer(stat.size, 1, maxEncoded)) throw new DesktopError("invalid_argument");
		return readFileSync(path);
	} catch (error) {
		if (error instanceof DesktopError) throw error;
		throw new DesktopError("failed");
	}
}

/** Immutable, synchronous host image. Release each image, including transform
 * results, in a finally block. */
export class NativeImage {
	private constructor(key: symbol, create: () => number) {
		if (key !== owner) throw new DesktopError("invalid_argument");
		const id = create();
		if (!id) throw new DesktopError("failed");
		handles.set(this, id);
	}

	/** Tight top-down, straight-alpha RGBA8. Core copies the caller's bytes. */
	static fromRGBA(rgba: Uint8Array, width: number, height: number, scale = 1000): NativeImage {
		if (!(rgba instanceof Uint8Array) || !dimensions(width, height) ||
			rgba.length !== width * height * 4 || !integer(scale, 1, 16000)) throw new DesktopError("invalid_argument");
		return new NativeImage(owner, () => idFrom(() => bytes("electrobunImageCreate", { width, height, scale }, rgba)));
	}

	/** Decode PNG or JPEG bytes. */
	static decode(encoded: Uint8Array, options: NativeImageDecodeOptions = {}): NativeImage {
		if (!options || typeof options !== "object" || Array.isArray(options)) throw new DesktopError("invalid_argument");
		const { maxEdge = 0, scale = 1000 } = options;
		if (!(encoded instanceof Uint8Array) || !integer(encoded.length, 1, maxEncoded) ||
			!integer(maxEdge, 0, 8192) || !integer(scale, 1, 16000)) throw new DesktopError("invalid_argument");
		return new NativeImage(owner, () => idFrom(() => bytes("electrobunImageDecode", { maxEdge, scale }, encoded)));
	}

	/** Synchronously load one local regular file (absolute path, up to 32 MiB). */
	static fromFile(path: string, options?: NativeImageDecodeOptions): NativeImage {
		return NativeImage.decode(readFile(path), options);
	}

	info(): NativeImageInfo {
		const id = handle(this);
		const { width, height, scale } = value(attempt(() => call<NativeImageInfo>("electrobunImageInfo", { id })));
		return { width, height, scale };
	}

	/** Op 1 resizes, 2 crops, and 3 changes the scale to `width`. */
	private transform(op: number, x: number, y: number, width: number, height: number): NativeImage {
		const id = handle(this);
		return new NativeImage(owner, () => value(attempt(() => call<number>("electrobunImageTransform", { id, op, x, y, width, height }))));
	}

	resize(width: number, height: number): NativeImage {
		if (!dimensions(width, height)) throw new DesktopError("invalid_argument");
		return this.transform(1, 0, 0, width, height);
	}

	crop(x: number, y: number, width: number, height: number): NativeImage {
		if (!dimensions(width, height) || !integer(x, 0, 8192 - width) ||
			!integer(y, 0, 8192 - height)) throw new DesktopError("invalid_argument");
		return this.transform(2, x, y, width, height);
	}

	/** Resample to a different scale while preserving logical size. */
	withScale(scale: number): NativeImage {
		if (!integer(scale, 1, 16000)) throw new DesktopError("invalid_argument");
		return this.transform(3, 0, 0, scale, 0);
	}

	/** Returns owned bytes. JPEG uses an opaque white matte and defaults to quality 90. */
	copy(format: NativeImageFormat, quality = format === "jpeg" ? 90 : 0): Uint8Array {
		const kind = format === "rgba" ? 1 : format === "png" ? 2 : format === "jpeg" ? 3 : 0;
		if (!kind || (kind === 3 ? !integer(quality, 1, 100) : quality !== 0)) throw new DesktopError("invalid_argument");
		const id = handle(this);
		const copied = value(attemptBytes(() => bytes("electrobunImageCopy", { id, format: kind, quality })));
		if (!copied.length) throw new DesktopError("failed");
		return copied;
	}

	/** Publish a PNG. For multiple formats use Utils.clipboardWrite with copy("png"). */
	writeClipboard(): void {
		check(status("electrobunWriteClipboardImage", { id: handle(this) }));
	}

	release(): void {
		const id = handles.get(this);
		if (!id) return;
		check(status("electrobunImageRelease", { id }));
		handles.delete(this);
	}

	[Symbol.dispose]() { this.release(); }
}

export function setTrayNativeImage(trayId: number, image: NativeImage) {
	if (!integer(trayId, 1, 0xffffffff)) throw new DesktopError("invalid_handle");
	check(status("electrobunSetTrayNativeImage", { id: trayId, image: handle(image) }));
}
