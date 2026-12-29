// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// Electrobun's adapter turns WebGPU into calls of Dawn's C functions. Here the classes are those that windows have (ui-core/canvas), and this file
// gives them a view to draw in.
import "./proc/canvasDoor.ts";
import { CanvasHost } from "../../ui-core/canvas/host.ts";
import { freed, gfx } from "../../ui-core/canvas/native.ts";
import {
	GPU, GPUAdapter, GPUBindGroup, GPUBindGroupLayout, GPUBuffer, GPUBufferUsage, GPUCanvasContext as CanvasContext, GPUColorWrite, GPUCommandBuffer,
	GPUCommandEncoder, GPUComputePassEncoder, GPUComputePipeline, GPUDevice, GPUMapMode, GPUPipelineLayout, GPUQueue, GPURenderPassEncoder,
	GPURenderPipeline, GPUSampler, GPUShaderModule, GPUShaderStage, GPUTexture, GPUTextureUsage, GPUTextureView,
} from "../../ui-core/canvas/webgpu.ts";
import { GpuWindow } from "./core/GpuWindow.ts";
import { WGPUView } from "./core/WGPUView.ts";
import { inflateZlib } from "./proc/inflate.ts";
import { WGPUBridge } from "./proc/wgpu.ts";
import { getWebgpuContextKey } from "./webgpuContextKey.ts";
import { createNativeWebgpuContext, registerWebgpuContextRelease, releaseNativeWebgpuContext, WebgpuContextRegistry } from "./webgpuContextRegistry.ts";
import { drawTest } from "./webgpuTest.ts";

type Size = { width: number; height: number };

const VIEW_CONTEXTS = new WebgpuContextRegistry<GPUCanvasContext>();

/** Electrobun's numbers for texture formats, which are those of webgpu.h. */
const formats: Record<number, string> = { 0x16: "rgba8unorm", 0x17: "rgba8unorm-srgb", 0x1b: "bgra8unorm", 0x1c: "bgra8unorm-srgb" };

/** Where a view's context is. Released is for good: its view is gone. */
export type ContextPhase = "unconfigured" | "configured" | "released";
export type ContextEvent = "configure" | "unconfigure" | "release";

/** Every legal step. Nothing changes a released context. */
export function contextStep(was: ContextPhase, event: ContextEvent): ContextPhase {
	if (was === "released") return was;
	if (event === "release") return "released";
	return event === "configure" ? "configured" : "unconfigured";
}

/** The context of a view. Unlike a page's, it has a size of its own, and ends when its view is removed. */
class GPUCanvasContext extends CanvasContext {
	width: number;
	height: number;
	_fallbackSize?: Size;
	#phase: ContextPhase = "unconfigured";
	constructor(host: CanvasHost) {
		super(host, host.id, host);
		this.width = host.width;
		this.height = host.height;
	}
	/** Without `size`, the canvas has the size its view had when the context was made, or the one a canvas shim was given. */
	configure(options: { device: GPUDevice; format?: string | number; alphaMode?: string; usage?: number; size?: Size; [key: string]: any }) {
		this.#assertLive();
		if (!options?.device) throw new Error("Cannot configure a WebGPU surface without a device");
		if (options.size) this._fallbackSize = { width: options.size.width, height: options.size.height };
		const { size: _, format = "bgra8unorm", ...rest } = options;
		super.configure({ ...rest, format: typeof format === "number" ? formats[format] ?? format : format });
		this.#phase = contextStep(this.#phase, "configure");
		this.#fit();
	}
	unconfigure() {
		this.#phase = contextStep(this.#phase, "unconfigure");
		super.unconfigure();
	}
	getCurrentTexture() {
		this.#assertLive();
		if (this.#phase !== "configured") throw new Error("WebGPU canvas context is not configured");
		this.#fit();
		return super.getCurrentTexture();
	}
	/** Submitted work appears by itself when the main thread is next idle, as in a page. This is here for scripts made for Electrobun. */
	present() {
		this.#assertLive();
	}
	_release() {
		this.#phase = contextStep(this.#phase, "release");
		this.unconfigure();
	}
	get _live() {
		return this.#phase !== "released";
	}
	#fit() {
		const { width, height } = this._fallbackSize ?? this;
		if (width !== this._host.width || height !== this._host.height) this._host.resize(width, height);
		this.width = width;
		this.height = height;
	}
	#assertLive() {
		if (this.#phase === "released") throw new Error("WebGPU canvas context has been released");
	}
}

const sizeOf = (view: WGPUView | GpuWindow): Size => (view instanceof GpuWindow ? view.getSize() : view.frame);

function createContext(view: WGPUView | GpuWindow) {
	const key = getWebgpuContextKey(view);
	const existing = VIEW_CONTEXTS.get(key);
	if (existing) {
		VIEW_CONTEXTS.lastCreatedContext = existing.context;
		return existing;
	}
	if ((view instanceof GpuWindow ? view.wgpuView?.ptr : view.ptr) == null) throw new Error("WGPUView pointer not available");
	if (!gfx) throw new Error("WebGPU is not available");

	const { width, height } = sizeOf(view);
	let host: CanvasHost | undefined;
	let context: GPUCanvasContext | undefined;
	// The canvas is the instance, and the view the surface that shows it.
	const ops = {
		createInstance() {
			const owner = {};
			host = new CanvasHost(owner, width, height);
			// It lives until it is released, not until `owner` is collected.
			freed.unregister(owner);
			return host.id;
		},
		createSurface: (canvas: number) => WGPUBridge.createSurfaceForView(canvas, key) ?? 0,
		unconfigureSurface: () => context?._release(),
		releaseSurface: (surface: number) => void WGPUBridge.releaseSurfaceForView(surface),
		releaseInstance: (canvas: number) => gfx.free(canvas),
	};
	const created = createNativeWebgpuContext(ops, ({ instance, surface }) => {
		context = new GPUCanvasContext(host!);
		context._fallbackSize = { width, height };
		host!.kind = "webgpu";
		host!.context = context;
		return { instance, surface, context, teardown: () => releaseNativeWebgpuContext({ instance, surface }, ops) };
	});
	VIEW_CONTEXTS.set(key, created);
	registerWebgpuContextRelease(key, () => VIEW_CONTEXTS.release(key));
	return created;
}

function createCanvasShim(view: GpuWindow | WGPUView) {
	const getSize = () => sizeOf(view);
	const size = getSize();
	const ctx = createContext(view);
	let width = size.width;
	let height = size.height;
	const syncFallbackSize = () => {
		ctx.context._fallbackSize = { width, height };
	};
	syncFallbackSize();
	return {
		get width() {
			return width;
		},
		set width(value: number) {
			width = value;
			syncFallbackSize();
		},
		get height() {
			return height;
		},
		set height(value: number) {
			height = value;
			syncFallbackSize();
		},
		clientWidth: size.width,
		clientHeight: size.height,
		style: {},
		getContext: (type: string) => {
			if (type !== "webgpu") return null;
			return ctx.context;
		},
		getBoundingClientRect: () => {
			const current = getSize();
			return {
				left: 0,
				top: 0,
				width: current.width,
				height: current.height,
			};
		},
		addEventListener: () => {},
		removeEventListener: () => {},
		setAttribute: () => {},
	};
}

function decodePngRGBA(data: Uint8Array) {
	if (data.byteLength < 8) throw new Error("Invalid PNG header");
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	const readU32 = (offset: number) => view.getUint32(offset, false);
	if (readU32(0) !== 0x89504e47) {
		throw new Error("Invalid PNG header");
	}
	let offset = 8;
	let width = 0;
	let height = 0;
	let bitDepth = 0;
	let colorType = 0;
	let compressed: Uint8Array | null = null;

	while (offset < data.length) {
		const length = readU32(offset);
		const type = String.fromCharCode(
			data[offset + 4]!,
			data[offset + 5]!,
			data[offset + 6]!,
			data[offset + 7]!,
		);
		const chunkStart = offset + 8;
		if (type === "IHDR") {
			width = readU32(chunkStart);
			height = readU32(chunkStart + 4);
			bitDepth = data[chunkStart + 8]!;
			colorType = data[chunkStart + 9]!;
		} else if (type === "IDAT") {
			const chunk = data.subarray(chunkStart, chunkStart + length);
			if (!compressed) {
				compressed = chunk;
			} else {
				const combined: Uint8Array = new Uint8Array(compressed.length + chunk.length);
				combined.set(compressed);
				combined.set(chunk, compressed.length);
				compressed = combined;
			}
		} else if (type === "IEND") {
			break;
		}
		offset += 12 + length;
	}

	if (!compressed) throw new Error("No IDAT chunk found");
	if (bitDepth !== 8) throw new Error("Only 8-bit PNG supported");
	if (colorType !== 6) throw new Error("Only RGBA PNG supported");

	const stride = width * 4;
	const inflated = inflateZlib(compressed, (stride + 1) * height);
	const out = new Uint8Array(width * height * 4);
	let inOffset = 0;
	let outOffset = 0;
	let prior = new Uint8Array(stride);

	for (let y = 0; y < height; y += 1) {
		const filter = inflated[inOffset]!;
		inOffset += 1;
		const row = inflated.subarray(inOffset, inOffset + stride);
		inOffset += stride;
		const recon = new Uint8Array(stride);

		if (filter === 0) {
			recon.set(row);
		} else if (filter === 1) {
			for (let i = 0; i < stride; i += 1) {
				const left = i >= 4 ? recon[i - 4]! : 0;
				recon[i] = (row[i]! + left) & 0xff;
			}
		} else if (filter === 2) {
			for (let i = 0; i < stride; i += 1) {
				recon[i] = (row[i]! + prior[i]!) & 0xff;
			}
		} else if (filter === 3) {
			for (let i = 0; i < stride; i += 1) {
				const left = i >= 4 ? recon[i - 4]! : 0;
				const up = prior[i]!;
				recon[i] = (row[i]! + Math.floor((left + up) / 2)) & 0xff;
			}
		} else if (filter === 4) {
			const paeth = (a: number, b: number, c: number) => {
				const p = a + b - c;
				const pa = Math.abs(p - a);
				const pb = Math.abs(p - b);
				const pc = Math.abs(p - c);
				if (pa <= pb && pa <= pc) return a;
				if (pb <= pc) return b;
				return c;
			};
			for (let i = 0; i < stride; i += 1) {
				const left = i >= 4 ? recon[i - 4]! : 0;
				const up = prior[i]!;
				const upLeft = i >= 4 ? prior[i - 4]! : 0;
				recon[i] = (row[i]! + paeth(left, up, upLeft)) & 0xff;
			}
		} else {
			throw new Error(`Unsupported PNG filter ${filter}`);
		}

		out.set(recon, outOffset);
		outOffset += stride;
		prior = recon;
	}

	return { width, height, data: out };
}
const gpu = new GPU();
const webgpu = {
	navigator: {
		/** Null when the Mac has no usable GPU. */
		async requestAdapter(options?: { compatibleSurface?: GPUCanvasContext; [key: string]: any }): Promise<GPUAdapter | null> {
			if (options?.compatibleSurface && !options.compatibleSurface._live) throw new Error("Cannot request an adapter for a released WebGPU surface");
			return gpu.requestAdapter(options);
		},
		getPreferredCanvasFormat: () => gpu.getPreferredCanvasFormat(),
		wgslLanguageFeatures: gpu.wgslLanguageFeatures,
	},
	createContext,
	GPUCanvasContext,
	utils: {
		createCanvasShim,
		decodePngRGBA,
	},
	install() {
		const old = (globalThis as any).navigator ?? {};
		// Cottontail's own is frozen.
		const nav = Object.isExtensible(old) ? old : Object.create(old);
		nav.gpu = webgpu.navigator;
		if (nav !== (globalThis as any).navigator) Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true, writable: true });
		(globalThis as any).GPUCanvasContext = GPUCanvasContext;
		for (const [name, values] of Object.entries({ GPUBufferUsage, GPUTextureUsage, GPUShaderStage, GPUMapMode, GPUColorWrite })) {
			(globalThis as any)[name] ??= values;
		}
	},
};

export async function drawViewTest(id: number, shader: number) {
	const view = WGPUView.adoptExisting(id);
	if (view) await drawTest(gpu, createContext(view).context, shader);
}

export {
	webgpu,
	GPUCanvasContext,
	GPUAdapter,
	GPUDevice,
	GPUQueue,
	GPUTexture,
	GPUTextureView,
	GPUBuffer,
	GPUSampler,
	GPUBindGroupLayout,
	GPUBindGroup,
	GPUPipelineLayout,
	GPUShaderModule,
	GPURenderPipeline,
	GPUComputePipeline,
	GPUComputePassEncoder,
	GPUCommandEncoder,
	GPUCommandBuffer,
	GPURenderPassEncoder,
	createCanvasShim,
	decodePngRGBA,
};
export default webgpu;
