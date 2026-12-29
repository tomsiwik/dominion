// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { isAbsolute } from "cottontail:path";
import { attempt, type Core } from "./answers.ts";
import type { statuses } from "./coreStatus.ts";
import { cleanText, utf8 } from "./filePaths.ts";
import { microtask } from "./microtask.ts";
import type { SaveAsOptions, SaveAsResult } from "./saveAs.ts";
import { DesktopError } from "./windowDisplay.ts";

const maxDestinationBytes = 16 * 1024;
const phases = ["requested", "started", "progress", "completed", "cancelled", "failed", "paused"] as const;
export type DownloadStatus = typeof statuses[number];
export type DownloadSaveOptions = Omit<SaveAsOptions, "windowId">;
export type WebviewDownloadEvent = Readonly<{
	webviewId: number;
	downloadId: number;
	phase: typeof phases[number];
	canPause: boolean;
	canResume: boolean;
	receivedBytes: number;
	/** -1 when the server has not supplied a size. */
	totalBytes: number;
	url: string;
	/** Untrusted suggestion only. Never use as a destination path. */
	filename: string;
	destinationPath: string;
	errorMessage: string;
}>;
export type WebviewDownloadHandler = (event: WebviewDownloadEvent) => void;

const actions = { accept: 1, cancel: 2, pause: 3, resume: 4 } as const;
/** Where one download is, for the host. One that ended is in no session. */
export type TransferState =
	/** Core asks where to save it. Only accept, save and cancel are allowed. `dialog` is there while save's dialog is open. */
	| { at: "requested"; dialog: AbortController | null }
	/** Core reported on it, and said what it allows now. */
	| { at: "moving"; canPause: boolean; canResume: boolean }
	/** Core took a control. Until it reports again only cancel is allowed. */
	| { at: "settling" };
export type TransferEvent =
	| { on: "dialogOpened"; dialog: AbortController }
	| { on: "dialogClosed" }
	| { on: "controlled" }
	| { on: "reported"; canPause: boolean; canResume: boolean };

/** Every legal step. Any other pair returns the same value. */
export function transferStep(was: TransferState, event: TransferEvent): TransferState {
	if (event.on === "controlled") return was.at === "settling" ? was : { at: "settling" };
	if (event.on === "reported") return { at: "moving", canPause: event.canPause, canResume: event.canResume };
	if (was.at !== "requested") return was;
	if (event.on === "dialogOpened") return was.dialog ? was : { at: "requested", dialog: event.dialog };
	return was.dialog ? { at: "requested", dialog: null } : was;
}

type Transfer = { state: TransferState };

/** The only writer of a download's state. A dialog that asks about a download no longer requested is closed. */
function stepTransfer(transfer: Transfer, event: TransferEvent) {
	const was = transfer.state;
	transfer.state = transferStep(was, event);
	if (was.at === "requested" && transfer.state.at !== "requested") was.dialog?.abort();
}
type Session = {
	windowId: number;
	handler: WebviewDownloadHandler;
	active: Map<number, Transfer>;
	lastId: number;
	queued: boolean;
};

function validId(id: number) {
	return Number.isInteger(id) && id > 0 && id <= 0xffffffff;
}

function validEvent(view: number, event: WebviewDownloadEvent) {
	return event && event.webviewId === view && validId(event.downloadId) && phases.includes(event.phase) &&
		typeof event.canPause === "boolean" && typeof event.canResume === "boolean" &&
		Number.isInteger(event.receivedBytes) && event.receivedBytes >= 0 &&
		Number.isInteger(event.totalBytes) && event.totalBytes >= -1 &&
		typeof event.url === "string" && typeof event.filename === "string" &&
		typeof event.destinationPath === "string" && typeof event.errorMessage === "string";
}

export function createDownloads(core: Core, saveAs: (options: SaveAsOptions) => Promise<SaveAsResult>) {
	const sessions = new Map<number, Session>();
	let stopped = false;

	function assertAvailable(handler: WebviewDownloadHandler) {
		if (typeof handler !== "function") throw new DesktopError("invalid_argument");
		if (stopped) throw new DesktopError("unavailable");
	}

	function remove(view: number) {
		const session = sessions.get(view);
		if (!session) return;
		sessions.delete(view);
		for (const { state } of session.active.values()) if (state.at === "requested") state.dialog?.abort();
		session.active.clear();
	}

	function control(view: number, id: number, action: keyof typeof actions, path?: string): DownloadStatus {
		if (!validId(id)) return "invalid_argument";
		const session = sessions.get(view);
		const transfer = session?.active.get(id);
		if (!session || !transfer) return "invalid_handle";
		const { state } = transfer;
		if (action === "accept") {
			if (state.at !== "requested") return "denied";
			if (state.dialog) return "would_block";
			if (!cleanText(path) || path.length > maxDestinationBytes || !isAbsolute(path) ||
				utf8(path) > maxDestinationBytes) return "invalid_argument";
		}
		if ((action === "pause" && !(state.at === "moving" && state.canPause)) ||
			(action === "resume" && !(state.at === "moving" && state.canResume))) {
			return "unavailable";
		}
		const status = core.status("electrobunControlWebviewDownload", {
			id: view, downloadId: id, action: actions[action], destination: action === "accept" ? path : "",
		});
		if (status === "ok") stepTransfer(transfer, { on: "controlled" });
		return status;
	}

	async function save(view: number, id: number, options: DownloadSaveOptions = {}): Promise<DownloadStatus> {
		if (!validId(id)) return "invalid_argument";
		const session = sessions.get(view);
		const transfer = session?.active.get(id);
		if (!session || !transfer) return "invalid_handle";
		if (transfer.state.at !== "requested") return "denied";
		if (transfer.state.dialog) return "would_block";
		const dialog = new AbortController();
		stepTransfer(transfer, { on: "dialogOpened", dialog });
		const abort = () => dialog.abort();
		let result: SaveAsResult;
		let signal: AbortSignal | undefined;
		try {
			signal = options?.signal;
			if (signal !== undefined && (!signal || typeof signal.addEventListener !== "function" ||
				typeof signal.removeEventListener !== "function")) {
				signal = undefined;
				throw new TypeError("Invalid abort signal");
			}
			signal?.addEventListener("abort", abort, { once: true });
			if (signal?.aborted) abort();
			// Only the host can supply hints. Never use a page-provided path.
			result = await saveAs({ ...options, windowId: session.windowId, signal: dialog.signal });
		} catch {
			result = { status: "failed" };
		} finally {
			signal?.removeEventListener("abort", abort);
			stepTransfer(transfer, { on: "dialogClosed" });
		}
		if (sessions.get(view) !== session || session.active.get(id) !== transfer || transfer.state.at !== "requested") {
			return "cancelled";
		}
		const status = dialog.signal.aborted ? "cancelled" : result.status === "ok"
			? control(view, id, "accept", result.path) : result.status;
		if (status !== "ok") control(view, id, "cancel");
		return status;
	}

	function deliver(view: number, session: Session, event: WebviewDownloadEvent) {
		if (!validEvent(view, event)) return;
		const { downloadId: id, phase } = event;
		let transfer = session.active.get(id);
		if (phase === "requested") {
			if (id <= session.lastId) return;
			session.lastId = id;
			transfer = { state: { at: "requested", dialog: null } };
			session.active.set(id, transfer);
		} else if (!transfer) return;
		else {
			stepTransfer(transfer, { on: "reported", canPause: event.canPause, canResume: event.canResume });
			if (phase === "completed" || phase === "failed" || phase === "cancelled") session.active.delete(id);
		}
		const onError = () => {
			if (transfer.state.at === "requested" && session.active.get(id) === transfer) control(view, id, "cancel");
		};
		try {
			const result: unknown = session.handler(Object.freeze(event));
			if (result !== undefined) void Promise.resolve(result).catch(onError);
		} catch {
			onError();
		}
	}

	// Only the native FIFO can grant control. Legacy page events never reach it.
	function wake(view: number) {
		const session = sessions.get(view);
		if (!session || session.queued) return;
		session.queued = true;
		const drain = () => {
			for (let i = 0; i < 32 && sessions.get(view) === session; i++) {
				const next = attempt(() => core.call<WebviewDownloadEvent>("electrobunReadWebviewDownload", { id: view }));
				if (next.status !== "ok") {
					session.queued = false;
					if (next.status === "invalid_handle" || next.status === "closed") remove(view);
					return;
				}
				deliver(view, session, next.value);
			}
			// Keep this session queued
			// across the yield so a reentrant wake cannot bypass the turn limit.
			if (sessions.get(view) === session) setTimeout(drain, 0);
		};
		microtask(drain);
	}

	function configure(view: number, windowId: number, handler: WebviewDownloadHandler) {
		assertAvailable(handler);
		if (sessions.has(view)) throw new DesktopError("denied");
		sessions.set(view, { windowId, handler, active: new Map(), lastId: 0, queued: false });
		try {
			const status = core.status("electrobunConfigureWebviewDownloads", { id: view });
			if (status !== "ok") throw new DesktopError(status);
		} catch (error) {
			remove(view);
			throw error;
		}
	}

	return {
		assertAvailable, configure, control, save, remove,
		/** A `webviewDownload` event of core: the view has something to read. */
		wake,
		stop() {
			stopped = true;
			for (const view of [...sessions.keys()]) remove(view);
		},
	};
}
