// GPU views on core. After Electrobun's proc/native.ts, MIT; see package/NOTICE.md. The names and errors are Electrobun's.
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { call, CoreError, on } from "./core.ts";
import { fileDrag } from "./desktopNative.ts";

type Id = { id: number };
type Frame = { x: number; y: number; width: number; height: number };

/** Does nothing when the view is gone, as in Electrobun. */
function tell<T>(name: string, args: Id & Record<string, unknown>, gone: T): T {
	try {
		return call(name, args);
	} catch (error) {
		if (!(error instanceof CoreError) || error.status !== "invalid_handle") throw error;
		return gone;
	}
}

export const wgpuRequest = {
	createWGPUView({ windowId, frame, autoResize, startTransparent, startPassthrough }: {
		windowId: number; frame: Frame; autoResize: boolean; startTransparent: boolean; startPassthrough: boolean;
	}): number {
		try {
			return call("createWGPUView", { windowId, ...frame, autoResize, startTransparent, startPassthrough });
		} catch {
			throw "Failed to create WGPUView";
		}
	},
	/** A view's handle is its id. */
	getWGPUViewPointer: ({ id }: Id): number | null => call("getWGPUViewPointer", { id }),
	wgpuViewSetFrame: (p: Id & Frame): void => void tell("setWGPUViewFrame", p, null),
	resizeWGPUView: ({ id, frame, masks = "[]" }: Id & { frame: Frame; masks?: string }): void => void tell("resizeWGPUView", { id, ...frame, masks }, null),
	wgpuViewSetTransparent: (p: Id & { transparent: boolean }): void => void tell("setWGPUViewTransparent", p, null),
	wgpuViewSetAlphaBlending: (p: Id & { enabled: boolean }): void => void tell("wgpuViewSetAlphaBlending", p, null),
	wgpuViewSetPassthrough: (p: Id & { passthrough: boolean }): void => void tell("setWGPUViewPassthrough", p, null),
	wgpuViewSetHidden: (p: Id & { hidden: boolean }): void => void tell("setWGPUViewHidden", p, null),
	wgpuViewRemove({ id }: Id): void {
		fileDrag.close(id);
		call("removeWGPUView", { id });
	},
	/** The address of the view's CALayer. */
	wgpuViewGetNativeHandle: ({ id }: Id): number | null => tell("getWGPUViewNativeHandle", { id }, 0) || null,
	runWGPUViewTest: ({ id }: Id): void => void tell("runWGPUViewTest", { id }, null),
	toggleWGPUViewTestShader: ({ id }: Id): void => void tell("toggleWGPUViewTestShader", { id }, null),
};

const noDawn = (name: string) => (..._: unknown[]): never => {
	throw new Error(`WGPUBridge.${name} takes pointers to Dawn's C structs, and Dominion has no Dawn. Use the webgpu export, which draws with Metal.`);
};

/**
 * Electrobun's functions on raw `webgpu.h` pointers. Dominion's WebGPU is not that C library, so only those that name a view work: `available` is
 * false, and the others throw. A canvas's id stands for the instance, and a view's id for the view and its surface.
 */
export const WGPUBridge = {
	available: false,
	createSurfaceForView: (canvas: number, view: number): number | null => tell<number | null>("wgpuCreateSurfaceForView", { id: view, canvas }, null),
	releaseSurfaceForView: (surface: number): boolean => tell("wgpuReleaseSurfaceForView", { id: surface }, false),
	runTest(viewId: number): void {
		if (wgpuRequest.getWGPUViewPointer({ id: viewId }) === null) console.error(`wgpuRunGPUTest: WGPUView not found for id ${viewId}`);
		else wgpuRequest.runWGPUViewTest({ id: viewId });
	},
	instanceCreateSurface: noDawn("instanceCreateSurface"),
	surfaceConfigure: noDawn("surfaceConfigure"),
	surfaceCapabilitiesFreeMembers: noDawn("surfaceCapabilitiesFreeMembers"),
	surfaceGetCurrentTexture: noDawn("surfaceGetCurrentTexture"),
	surfacePresent: noDawn("surfacePresent"),
	queueOnSubmittedWorkDone: noDawn("queueOnSubmittedWorkDone"),
	bufferMapAsync: noDawn("bufferMapAsync"),
	instanceWaitAny: noDawn("instanceWaitAny"),
	bufferReadSync: noDawn("bufferReadSync"),
	bufferReadSyncInto: noDawn("bufferReadSyncInto"),
	bufferReadbackBegin: noDawn("bufferReadbackBegin"),
	bufferReadbackStatus: noDawn("bufferReadbackStatus"),
	bufferReadbackFree: noDawn("bufferReadbackFree"),
	createAdapterDeviceMainThread: noDawn("createAdapterDeviceMainThread"),
};

const window = electrobunEventEmitter.events.window;
on("windowKey", ({ id, keyCode, modifiers, down, repeat }) => {
	const event = (down ? window.keyDown : window.keyUp)({ id, keyCode, modifiers, isRepeat: repeat });
	electrobunEventEmitter.emitEvent(event);
	electrobunEventEmitter.emitEvent(event, id);
});
