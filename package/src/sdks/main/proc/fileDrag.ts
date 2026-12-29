// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { attempt, type Core, type Failed } from "./answers.ts";
import type { Status } from "./core.ts";
import { validPath, validPaths } from "./filePaths.ts";
import { microtask } from "./microtask.ts";

export type FileDragAction = "copy" | "link";
export type FileDropStatus = "ok" | Status;
export type FileDropEvent = { path: string; x: number; y: number; action: FileDragAction };
export type FileDragResult = { status: "ok"; action: FileDragAction } | Failed;

function actionMask(actions: readonly FileDragAction[]) {
	if (!Array.isArray(actions)) return 0;
	let mask = 0;
	for (const action of actions) {
		if (action === "copy") mask |= 1;
		else if (action === "link") mask |= 2;
		else return 0;
	}
	return mask;
}

function accepted(value: number, mask: number): FileDragAction | undefined {
	if (!(value & mask)) return;
	if (value === 1) return "copy";
	if (value === 2) return "link";
	return;
}

type Drop = { handler: (event: FileDropEvent) => void; mask: number; queued: boolean };
type Drag = { view: number; mask: number; resolve: (result: FileDragResult) => void };

export function createFileDrag(core: Core) {
	const drops = new Map<number, Drop>();
	const drags = new Map<string, Drag>();

	function drain(view: number, drop: Drop) {
		drop.queued = false;
		while (drops.get(view) === drop) {
			const next = attempt(() => core.call<{ path: string; x: number; y: number; action: number }>("electrobunReadFileDrop", { view }));
			if (next.status !== "ok") {
				if (next.status === "invalid_handle" || next.status === "closed") drops.delete(view);
				return;
			}
			const { path, x, y } = next.value;
			const action = accepted(next.value.action, drop.mask);
			if (!action || !validPath(path) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
			try {
				drop.handler({ path, x, y, action });
			} catch (error) {
				console.error("File drop handler failed", error);
			}
		}
	}

	/** A `file-drop-ready` event. */
	function dropReady(view: number) {
		const drop = drops.get(view);
		if (!drop || drop.queued) return;
		drop.queued = true;
		microtask(() => drain(view, drop));
	}

	const setActions = (view: number, actions: number) => core.status("electrobunSetFileDrop", { view, actions });

	function setFileDrop(view: number, handler: Drop["handler"] | null, actions: readonly FileDragAction[]): FileDropStatus {
		if (handler === null) {
			const status = setActions(view, 0);
			if (status === "ok" || status === "invalid_handle" || status === "closed") drops.delete(view);
			return status;
		}
		const mask = actionMask(actions);
		if (!mask || typeof handler !== "function") return "invalid_argument";
		const status = setActions(view, mask);
		if (status === "ok") drops.set(view, { handler, mask, queued: false });
		return status;
	}

	function finish(token: string, reason?: "closed" | "invalid_handle") {
		const drag = drags.get(token);
		if (!drag) return;
		const args = { view: drag.view, token };
		let result: FileDragResult;
		if (reason) result = { status: reason };
		else {
			const read = attempt(() => core.call<{ action: number }>("electrobunReadDragFiles", args));
			if (read.status === "would_block") return;
			if (read.status !== "ok") result = read;
			else {
				const action = accepted(read.value.action, drag.mask);
				result = action ? { status: "ok", action } : { status: "failed" };
			}
		}
		drags.delete(token);
		core.status("electrobunReleaseDragFiles", args);
		drag.resolve(result);
	}

	async function dragFiles(view: number, paths: readonly string[], actions: readonly FileDragAction[]): Promise<FileDragResult> {
		const mask = actionMask(actions);
		if (!mask || !validPaths(paths)) return { status: "invalid_argument" };
		const started = attempt(() => core.call<{ token: string }>("electrobunDragFilesWithWake", { view, paths, actions: mask }));
		if (started.status !== "ok") return started;
		return new Promise<FileDragResult>(resolve => drags.set(started.value.token, { view, mask, resolve }));
	}

	function close(view: number) {
		if (drops.delete(view)) setActions(view, 0);
		for (const [token, drag] of [...drags]) if (drag.view === view) finish(token, "invalid_handle");
	}

	function stop() {
		for (const view of drops.keys()) setActions(view, 0);
		drops.clear();
		for (const token of [...drags.keys()]) finish(token, "closed");
	}

	return { setFileDrop, dragFiles, dropReady, dragReady: (token: string) => finish(token), close, stop };
}
