// GPU views, windows and WebGPU of the SDK on the real core, with the fake system: its device accepts everything and draws nothing.
import { call as raw } from "dominion:core";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { GpuWindow, GpuWindowMap } from "../core/GpuWindow.ts";
import { WGPUView } from "../core/WGPUView.ts";
import { inflateZlib } from "../proc/inflate.ts";
import { WGPUBridge, wgpuRequest } from "../proc/wgpu.ts";
import WGPU, { native } from "../webGPU.ts";
import webgpu, { contextStep, createCanvasShim, decodePngRGBA, GPUAdapter, GPUCanvasContext, GPUDevice, type ContextEvent, type ContextPhase } from "../webgpuAdapter.ts";
import { expect, test } from "./expect.ts";

const system = (event: object) => raw("fake.event", event);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const views = (): any[] => raw("fake.gpuViews");
const shown = (id: number) => views().find((v) => v.id === id);
const options = { title: "gpu", frame: { x: 10, y: 20, width: 300, height: 200 }, activate: false };
const gfx = (globalThis as any).__dominion.gfx;

/** Runs `body` and returns the calls that reached the canvas functions. */
async function calls(body: () => unknown): Promise<any[][]> {
	const seen: any[][] = [], kept = { ...gfx };
	for (const name of Object.keys(kept)) gfx[name] = (...args: any[]) => { seen.push([name, ...args.map((a) => (a instanceof ArrayBuffer ? a.slice(0) : a))]); return kept[name](...args); };
	try { await body(); } finally { Object.assign(gfx, kept); }
	return seen;
}
const ops = (seen: any[][]) => seen.map(([name, op]) => (name === "gpu" ? op : name));

test("WGPUView places, switches and removes a native view", () => {
	const window = new GpuWindow(options);
	const view = new WGPUView({ windowId: window.id, frame: { x: 1, y: 2, width: 30, height: 40 }, autoResize: false, startTransparent: true, startPassthrough: true });
	expect(view.ptr).toBe(view.id);
	expect(shown(view.id)).toEqual({ id: view.id, window: window.id, frame: [1, 2, 30, 40], masks: [], autoResize: false, hidden: false, transparent: true, passthrough: true, blending: false });
	view.setFrame(5, 6, 70, 80);
	view.setTransparent(false);
	view.setPassthrough(false);
	view.setHidden(true);
	view.setAlphaBlending(true);
	expect(view.frame).toEqual({ x: 5, y: 6, width: 70, height: 80 });
	expect(shown(view.id)).toEqual({ id: view.id, window: window.id, frame: [5, 6, 70, 80], masks: [], autoResize: false, hidden: true, transparent: false, passthrough: false, blending: true });
	wgpuRequest.resizeWGPUView({ id: view.id, frame: { x: 0, y: 0, width: 9, height: 9 }, masks: JSON.stringify([{ x: 1, y: 2, width: 3, height: 4, borderRadius: 5 }]) });
	expect(shown(view.id).masks).toEqual([1, 2, 3, 4, 5]);
	expect(view.getNativeHandle()).toBe(1000 + view.id);
	expect(WGPUView.getById(view.id)).toBe(view);
	expect(WGPUView.getAll().includes(view)).toBe(true);
	expect(WGPUView.adoptExisting(view.id)).toBe(view);
	expect(WGPUView.adoptExisting(9999)).toBeUndefined();

	const order: string[] = [];
	view.onBeforeRemove(() => void order.push(`before ${shown(view.id) !== undefined}`));
	view.onBeforeRemove(() => void order.push("unsubscribed"))();
	view.remove();
	view.remove();
	expect(order).toEqual(["before true"]);
	expect(view.isRemoved).toBe(true);
	expect(view.ptr).toBeNull();
	expect(shown(view.id)).toBeUndefined();
	expect(WGPUView.getById(view.id)).toBeUndefined();
	// What is told to a view that is gone is ignored, as in Electrobun.
	view.setHidden(true);
	expect(view.getNativeHandle()).toBeNull();
	expect(view.setFileDrop(() => {})).toBe("invalid_handle");
	let failure: unknown;
	try { new WGPUView({ windowId: 0 }); } catch (error) { failure = error; }
	expect(failure).toBe("Failed to create WGPUView");
	window.close();
});

test("dragFiles on a removed GPU view answers at once", async () => {
	const window = new GpuWindow(options);
	const view = window.wgpuView;
	view.remove();
	expect(await view.dragFiles(["/tmp/a"])).toEqual({ status: "invalid_handle" });
	window.close();
});

test("frame-updated reaches the handlers of its view", () => {
	const window = new GpuWindow(options);
	let heard = 0;
	window.wgpuView.on("frame-updated", () => void heard++);
	electrobunEventEmitter.emit(`frame-updated-${window.wgpuViewId}`, {});
	expect(heard).toBe(1);
	window.close();
});

test("GpuWindow has a view that fills it, and takes it along when it closes", async () => {
	const window = new GpuWindow({ ...options, transparent: true, trafficLightOffset: { x: 3, y: 4 } });
	const { id, wgpuViewId } = window;
	expect(GpuWindow.getById(id)).toBe(window);
	expect(window.ptr).toBe(id);
	expect([window.title, window.transparent, window.trafficLightOffset, window.state]).toEqual(["gpu", true, { x: 3, y: 4 }, "created"]);
	expect(window.wgpuView).toBe(WGPUView.getById(wgpuViewId));
	const native = shown(wgpuViewId);
	expect([native.window, native.frame, native.autoResize, native.blending, native.transparent]).toEqual([id, [0, 0, 300, 200], true, true, false]);

	window.setTitle("other");
	expect(window.title).toBe("other");
	window.setFrame(1, 2, 400, 300);
	expect(window.getFrame()).toEqual({ x: 1, y: 2, width: 400, height: 300 });
	window.setPosition(7, 8);
	window.setSize(500, 350);
	expect(window.getPosition()).toEqual({ x: 7, y: 8 });
	expect(window.getSize()).toEqual({ width: 500, height: 350 });
	expect(window.frame).toEqual({ x: 7, y: 8, width: 500, height: 350 });
	expect(window.getContentBounds()!.width).toBe(500);
	window.setWindowButtonPosition(11, 12);
	expect(window.getWindowButtonPosition()).toEqual({ x: 11, y: 12 });
	window.center();
	expect(window.getPosition()).not.toEqual({ x: 7, y: 8 });
	window.minimize();
	expect(window.isMinimized()).toBe(true);
	window.unminimize();
	expect(window.isMinimized()).toBe(false);
	window.maximize();
	expect(window.isMaximized()).toBe(true);
	window.unmaximize();
	expect(window.isMaximized()).toBe(false);
	window.setFullScreen(true);
	expect(window.isFullScreen()).toBe(true);
	window.setFullScreen(false);
	window.setAlwaysOnTop(true);
	expect(window.isAlwaysOnTop()).toBe(true);
	window.hide();
	expect([window.isVisible(), raw("isWindowVisible", { id })]).toEqual([false, false]);
	window.showInactive();
	expect([window.isVisible(), raw("isWindowVisible", { id })]).toEqual([true, true]);
	window.hide();
	window.show();
	expect(raw("isWindowVisible", { id })).toBe(true);
	window.activate();
	window.focus();
	window.setContentLimits({ minWidth: 100, minHeight: 100 });
	window.setResizable(false);
	const child = new GpuWindow(options);
	child.setParent(window);
	expect(() => window.setParent(child)).toThrow();
	child.setParent(null);

	// Closing waits for the handlers' answer.
	const refuse = (event: any) => { event.response = { allow: false }; };
	const stop = window.on("will-close", refuse);
	window.requestClose();
	await settle();
	expect(window.ptr).toBe(id);
	stop();
	window.off("will-close", refuse);
	const other = new WGPUView({ windowId: id });
	window.requestClose();
	await settle();
	expect(window.ptr).toBeNull();
	expect(GpuWindowMap[id]).toBeUndefined();
	expect([WGPUView.getById(wgpuViewId), other.isRemoved, shown(wgpuViewId), shown(other.id)]).toEqual([undefined, true, undefined, undefined]);
	expect(WGPUView.getById(child.wgpuViewId)).toBe(child.wgpuView);
	child.close();
	await settle();
});

test("a window without a place is centered, and keys reach its handlers", async () => {
	const window = new GpuWindow({ title: "", frame: { width: 200, height: 100 } });
	expect(window.title).toBe("New Window");
	expect(window.frame).toEqual(window.getFrame());
	expect(window.frame.x > 0).toBe(true);
	const seen: any[] = [];
	window.on("keyDown", (event: any) => void seen.push(["down", event.data]));
	window.on("keyUp", (event: any) => void seen.push(["up", event.data]));
	system({ type: "windowKey", id: window.id, keyCode: 7, modifiers: 9, down: true, repeat: true });
	system({ type: "windowKey", id: window.id, keyCode: 7, modifiers: 0, down: false, repeat: false });
	await settle();
	expect(seen).toEqual([["down", { id: window.id, keyCode: 7, modifiers: 9, isRepeat: true }], ["up", { id: window.id, keyCode: 7, modifiers: 0, isRepeat: false }]]);
	window.close();
});

test("WGPU.native says that there is no Dawn, and WGPUBridge does what needs none", () => {
	expect(WGPU.native).toBe(native);
	expect([native.available, native.path, native.symbols]).toEqual([false, null, {}]);
	native.close();
	expect(WGPUBridge.available).toBe(false);
	const window = new GpuWindow(options), id = window.wgpuViewId, canvas = gfx.create(4, 4);
	expect(WGPUBridge.createSurfaceForView(canvas, id)).toBe(id);
	expect(WGPUBridge.releaseSurfaceForView(id)).toBe(true);
	expect(WGPUBridge.releaseSurfaceForView(id)).toBe(false);
	expect(WGPUBridge.createSurfaceForView(canvas, 9999)).toBeNull();
	for (const name of ["instanceCreateSurface", "surfaceConfigure", "surfaceCapabilitiesFreeMembers", "surfaceGetCurrentTexture", "surfacePresent", "queueOnSubmittedWorkDone",
		"bufferMapAsync", "instanceWaitAny", "bufferReadSync", "bufferReadSyncInto", "bufferReadbackBegin", "bufferReadbackStatus", "bufferReadbackFree", "createAdapterDeviceMainThread"] as const) {
		expect(() => (WGPUBridge[name] as any)(1, 2, 3)).toThrow(name);
	}
	window.close();
});

test("runTest draws a triangle with the shader that toggling chooses", async () => {
	const window = new GpuWindow(options), id = window.wgpuViewId;
	const seen = await calls(async () => {
		WGPUBridge.runTest(id);
		await settle();
		wgpuRequest.toggleWGPUViewTestShader({ id });
		await settle();
	});
	const pipelines = seen.filter(([name, op]) => name === "gpu" && op === 6).map((c) => JSON.parse(c[3]));
	expect(pipelines.length).toBe(2);
	expect(pipelines[0].fragment === pipelines[1].fragment).toBe(false);
	expect(ops(seen).filter((op) => op === 11).length).toBe(2);
	WGPUBridge.runTest(9999);
	window.close();
});

test("a view's context is configured, drawn to, resized and released", async () => {
	const window = new GpuWindow(options);
	const view = new WGPUView({ windowId: window.id, frame: { x: 0, y: 0, width: 64, height: 32 } });
	const made = webgpu.createContext(view);
	expect(webgpu.createContext(view) === made).toBe(true);
	expect(made.context instanceof webgpu.GPUCanvasContext).toBe(true);
	expect(GPUCanvasContext).toBe(webgpu.GPUCanvasContext);
	expect(() => made.context.getCurrentTexture()).toThrow("not configured");
	const adapter = (await webgpu.navigator.requestAdapter({ compatibleSurface: made.context }))!;
	expect(adapter instanceof GPUAdapter).toBe(true);
	const device = await adapter.requestDevice();
	expect(device instanceof GPUDevice).toBe(true);
	expect(webgpu.navigator.getPreferredCanvasFormat()).toBe("bgra8unorm");
	expect(() => made.context.configure({ device, format: "rgba8unorm" })).toThrow("rgba8unorm");
	const seen = await calls(() => {
		made.context.configure({ device, format: 0x1b, alphaMode: "premultiplied" });
		const texture = made.context.getCurrentTexture();
		expect([texture.width, texture.height]).toEqual([64, 32]);
		const encoder = device.createCommandEncoder();
		encoder.beginRenderPass({ colorAttachments: [{ view: texture.createView(), loadOp: "clear", storeOp: "store" }] }).end();
		device.queue.submit([encoder.finish()]);
		made.context.present();
		made.context.configure({ device, format: "bgra8unorm", size: { width: 10, height: 20 } });
		expect(made.context.getCurrentTexture().height).toBe(20);
	});
	expect(ops(seen)).toEqual([14, 15, 4, 11, 14, "resize", 15]);

	const again = await calls(() => view.remove());
	expect(ops(again).includes("free")).toBe(true);
	expect(() => made.context.getCurrentTexture()).toThrow("released");
	expect(() => made.context.configure({ device })).toThrow("released");
	expect(() => webgpu.createContext(view)).toThrow("not available");
	let failure: any;
	try { await webgpu.navigator.requestAdapter({ compatibleSurface: made.context }); } catch (error) { failure = error; }
	expect(failure?.message).toContain("released");
	window.close();
});

test("a canvas shim follows its window and gives its size to the context", async () => {
	const window = new GpuWindow(options);
	const canvas = webgpu.utils.createCanvasShim(window);
	expect(createCanvasShim).toBe(webgpu.utils.createCanvasShim);
	const size = window.getSize();
	expect([canvas.width, canvas.height, canvas.clientWidth]).toEqual([size.width, size.height, size.width]);
	expect(canvas.getContext("2d")).toBeNull();
	const context = canvas.getContext("webgpu")!;
	const device = await (await webgpu.navigator.requestAdapter())!.requestDevice();
	context.configure({ device });
	canvas.width = 77;
	expect(context.getCurrentTexture().width).toBe(77);
	window.setSize(640, 480);
	expect(canvas.getBoundingClientRect()).toEqual({ left: 0, top: 0, width: 640, height: 480 });
	window.close();
});

test("buffers keep what is written, and mapped memory goes back when it is unmapped", async () => {
	const device = await (await webgpu.navigator.requestAdapter())!.requestDevice();
	const made = device.createBuffer({ size: 8, usage: 0x0008, mappedAtCreation: true });
	new Uint8Array(made.getMappedRange()).set([1, 2, 3, 4, 5, 6, 7, 8]);
	const wrote = await calls(() => made.unmap());
	expect(wrote.map(([name, , offset, data]) => [name, offset, [...new Uint8Array(data)]])).toEqual([["unmapped", 0, [1, 2, 3, 4, 5, 6, 7, 8]]]);

	const read = device.createBuffer({ size: 8, usage: 0x0009 });
	device.queue.writeBuffer(read, 0, new Float32Array([1.5, -2]));
	await read.mapAsync(1);
	expect([...new Float32Array(read.getMappedRange())]).toEqual([1.5, -2]);
	// Memory mapped to read is not written back.
	expect(await calls(() => read.unmap())).toEqual([]);
	// A write that doesn't fit never leaves JavaScript.
	device.pushErrorScope("validation");
	const none = await calls(() => {
		try { device.queue.writeBuffer(read, 4, new Uint8Array(8)); } catch {}
		try { device.queue.writeBuffer(read, 1, new Uint8Array(4)); } catch {}
	});
	expect(ops(none).includes(9)).toBe(false);
	await device.popErrorScope();
});

test("install adds navigator.gpu and numeric flags, and keeps what is there", () => {
	const g = globalThis as any, flags = { MAP_READ: 99 };
	const kept = g.GPUBufferUsage;
	g.GPUBufferUsage = flags;
	webgpu.install();
	expect(g.navigator.gpu).toBe(webgpu.navigator);
	expect(g.GPUCanvasContext).toBe(webgpu.GPUCanvasContext);
	expect(g.GPUBufferUsage).toBe(flags);
	expect([g.GPUTextureUsage.RENDER_ATTACHMENT, g.GPUShaderStage.COMPUTE, g.GPUMapMode.READ, g.GPUColorWrite.ALL]).toEqual([16, 4, 1, 15]);
	g.GPUBufferUsage = kept;
});

const from64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

test("decodePngRGBA reads every filter, and refuses damaged files", () => {
	const file = from64("iVBORw0KGgoAAAANSUhEUgAAAAkAAAAGCAYAAAARx7TFAAAAFElEQVR42jXMvwpBYRzG8QenDDZFrzIonfmNstEAAAChSURBVFgNUha7MiuU2eRcAvdgcAW2l8Vi0291ARYpi8VyFsU5Lz+Pf8OnZ3n6AoD6aWi7CB23oLMAullBjw6a6kKrW2gig97n5OeoTDXi2e9Qn0bQJE94H+lJD3IUU0R3uqXyWE+MZ58mQ1n7MAUqWWcq1s2XNjZ1G3vfElgCS2AJ7s//LRoQHaQlmhblumhJuAvkEq7knHNyanblMNzK/gVi31g6oaQUjAAAAABJRU5ErkJggg==");
	const { width, height, data } = decodePngRGBA(file);
	expect(webgpu.utils.decodePngRGBA).toBe(decodePngRGBA);
	expect([width, height, data.length]).toEqual([9, 6, 216]);
	const wanted: number[] = [];
	for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) wanted.push((x * 37 + y * 11) & 255, (x * x * 7) & 255, (y * 90) & 255, 255 - x * y);
	expect([...data]).toEqual(wanted);
	expect(() => decodePngRGBA(new Uint8Array(4))).toThrow("Invalid PNG header");
	expect(() => decodePngRGBA(file.slice(0, 60))).toThrow();
});

test("inflateZlib reads all three kinds of blocks, and checks its input", () => {
	const text = (data: string, size: number) => [...inflateZlib(from64(data), size)];
	expect(text("eAEBAwD8/wECAwANAAc=", 3)).toEqual([1, 2, 3]);
	expect(String.fromCharCode(...text("eNpLTMQASQBPpweW", 20))).toBe("aaaaaaaaaaaaaaaaaaab");
	const many = "eNqNj9t2qkAQBVFUROQqEEAu//+Xqd3NkGTlrKwzD4bpXbt6EkX/PKdwzvuJ7Vx0rjo3TsK5c1LOg5Nl2fP5zPO8KIqyLKuqquumaV6vV9t2Xdf3Hx/DMIzjNL3f87ws67ptWiW7tDLepcIjCYZadcqqUqRHjZY6arA/NVy04FZrBifXwIHJCiVIjCE7EYDv+RGH1MOvTE1F6oUEKSUPvGJzlk1vXKfzPi7KuhGtqeBbkj6cRb4PZUZ8zHgJbTjKKG2E0CiaLBkd8okz88r7af0YQGBR5Y87fGfGEPvVUrMJ3nimQrGqsspvnlHMS7TW4xWKqMkZLp5onTAZsFcNOqMImvZjRKYG0Nc3czHsz3nboO5NUsazxmhePbQs/rmejk8DjF2sVjYyfM+PYSA9ts7xpZnSwNGgixALarCsQGI6G60no/pxiTwb5yiWS1B8e+R1Gz5sQmQMMC2M1/sTD9sMUYJPYm3YB08Gb0kKKrzLAq9iF/Aff+G9d949caJFFptOY60RLbsov3rJ4TSny/+xT7OSDWIVXlMZnHlvl3teC/3xh6FlIJAU6FEvX4NkOFcW1kbgmnlU2Y7rOQmzwE0HEC5KDIuu1mHhj/wYBcoDY62uWBJBUqkN+uvXFcbkzbBYa421QLZukrl/n27CDdnD66PqNFbzXrxEH4P4XrTTds3qfma/ZzgSqR0Ln72cALDoVYswhOiPO/wSp2X3DkOXGGmJcOKTYq3bGdqAKKDx7D/18bPPhAh+jdFN3SSXpWjxld18Rr/ELOIdxoJBeBinPMDmarLfR0Ila3kxbf4BAcctZCLx0QvjRIJHoEP+68MjYwxWS3V5AofCp9gpwcYPR46LJcIumTr1ECWeqjed0ioMjGCXKtWwaUhtuTzxQPKI0Wh8W1J4KM0nhYR2Og==";
	expect(text(many, 2000)).toEqual(Array.from({ length: 2000 }, (_, i) => ((i * i) >> 9) & 31));
	for (const size of [0, 1999, 2001]) expect(() => text(many, size)).toThrow("Invalid compressed data");
	for (const data of ["", "eJw=", "AAAAAA==", "eJwHAAAA"]) expect(() => text(data, 1)).toThrow("Invalid compressed data");
});

test("a view's context goes from one named state to the next, and a released one nowhere", () => {
	const phases: ContextPhase[] = ["unconfigured", "configured", "released"], events: ContextEvent[] = ["configure", "unconfigure", "release"];
	const legal: string[] = [];
	for (const was of phases) for (const event of events) {
		const next = contextStep(was, event);
		if (next !== was) legal.push(`${was} ${event} -> ${next}`);
	}
	expect(legal).toEqual([
		"unconfigured configure -> configured", "unconfigured release -> released",
		"configured unconfigure -> unconfigured", "configured release -> released",
	]);
});
