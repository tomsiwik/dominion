// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { isAbsolute } from "cottontail:path";
import { attempt, type Core } from "./answers.ts";
import type { Status as Failure } from "./core.ts";
import { cleanText, maxPath, utf8, type FilePathResult } from "./filePaths.ts";
import { microtask } from "./microtask.ts";
import type { SaveAsOptions, SaveAsResult } from "./saveAs.ts";

/** Points at 72 per inch. Swap width and height for landscape. */
export type WebviewPageSettings = {
	width: number;
	height: number;
	marginTop: number;
	marginRight: number;
	marginBottom: number;
	marginLeft: number;
};

export type WebviewOutputCapabilities = {
	print: boolean;
	pdf: boolean;
	png: boolean;
	printPageSettings: boolean;
	pdfPageSettings: boolean;
	/** Print success only means the dialog launch was accepted. */
	printLaunchOnly: boolean;
};

export type WebviewPrintOptions = { page?: WebviewPageSettings; signal?: AbortSignal };
export type WebviewPNGOptions = { signal?: AbortSignal } & (
	| { path: string; saveAs?: never }
	| { saveAs: Pick<SaveAsOptions, "folder" | "filename">; path?: never }
);
export type WebviewPDFOptions = WebviewPNGOptions & { page?: WebviewPageSettings };
export type WebviewExportResult = FilePathResult;
type Status = "ok" | Failure;
export type WebviewPrintResult = { status: Status };

type View = { id: number; windowId: number; isRemoved: boolean };
type Pending = { finish: (reason?: "invalid_handle" | "closed" | "cancelled") => void };

function settings(page: WebviewPageSettings | undefined) {
	if (page === undefined) return null;
	if (!page || typeof page !== "object" || Object.keys(page).length !== 6) return;
	const { width, height, marginTop, marginRight, marginBottom, marginLeft } = page;
	const values = { width, height, marginTop, marginRight, marginBottom, marginLeft };
	if (!Object.values(values).every(Number.isFinite) ||
		width < 36 || height < 36 || width > 14400 || height > 14400 ||
		Math.min(marginTop, marginRight, marginBottom, marginLeft) < 0 ||
		width - marginLeft - marginRight < 1 || height - marginTop - marginBottom < 1) return;
	return JSON.stringify(values);
}

export function createWebviewOutput(
	core: Core,
	saveAs: (options: SaveAsOptions) => Promise<SaveAsResult>,
) {
	const pending = new Map<number, Pending>();
	let stopped = false;
	let queued = false;
	const flagsOf = (id: number) => attempt(() => core.call<number>("electrobunWebviewOutputCapabilities", { id }));

	function capabilities(view: View): WebviewOutputCapabilities | null {
		if (stopped || view.isRemoved) return null;
		const read = flagsOf(view.id);
		if (read.status !== "ok") return null;
		const flags = read.value;
		return {
			print: !!(flags & 1), pdf: !!(flags & 2), png: !!(flags & 4),
			printPageSettings: !!(flags & 8), pdfPageSettings: !!(flags & 16),
			printLaunchOnly: !!(flags & 32),
		};
	}

	function run(view: View, kind: 1, options: WebviewPrintOptions): Promise<WebviewPrintResult>;
	function run(view: View, kind: 2 | 4, options: WebviewPDFOptions): Promise<WebviewExportResult>;
	async function run(view: View, kind: 1 | 2 | 4, options: WebviewPrintOptions | WebviewPDFOptions) {
		const { id } = view;
		if (stopped) return { status: "closed" };
		if (view.isRemoved) return { status: "invalid_handle" };
		if (pending.has(id)) return { status: "would_block" };
		if (!options || typeof options !== "object" || Array.isArray(options)) return { status: "invalid_argument" };
		const { signal, page } = options;
		if (signal !== undefined && (!signal || typeof signal.addEventListener !== "function" ||
			typeof signal.removeEventListener !== "function")) return { status: "invalid_argument" };
		if (signal?.aborted) return { status: "cancelled" };
		const config = settings(page);
		if (config === undefined || (kind === 4 && config)) return { status: "invalid_argument" };
		const { path: requestedPath, saveAs: dialog } = options as WebviewPDFOptions;
		if (kind === 1 ? (requestedPath !== undefined || dialog !== undefined)
			: (requestedPath === undefined) === (dialog === undefined)) return { status: "invalid_argument" };

		let path = requestedPath;
		let document: number | undefined;
		const extension = kind === 2 ? "pdf" : "png";
		if (dialog !== undefined) {
			if (!dialog || typeof dialog !== "object" || Array.isArray(dialog)) return { status: "invalid_argument" };
			// Core checks support at start. Only preflight when we would otherwise
			// prompt the user for a destination we cannot use.
			const flags = flagsOf(id);
			if (flags.status !== "ok") return flags;
			if (!(flags.value & kind) || (config && !(flags.value & 16))) return { status: "unavailable" };
			// Navigation can replace a document without changing its URL. Capture
			// an opaque identity before yielding; the renderer checks it atomically
			// at start. A stale ticket must never retry as unguarded output.
			const ticket = attempt(() => core.call<number>("electrobunGetWebviewOutputDocument", { id }));
			if (ticket.status !== "ok") return ticket;
			if (!ticket.value) return { status: "failed" };
			document = ticket.value;

			const controller = new AbortController();
			let interrupted: Status | undefined;
			const abort = () => controller.abort();
			pending.set(id, { finish(reason) {
				if (!reason) return; // unrelated output wake during Save As
				interrupted = reason;
				abort();
			} });
			signal?.addEventListener("abort", abort, { once: true });
			try {
				const result = await saveAs({
					...dialog, windowId: view.windowId, extensions: [extension], signal: controller.signal,
				});
				if (interrupted) return { status: interrupted };
				if (signal?.aborted) return { status: "cancelled" };
				if (result.status !== "ok") return result;
				path = result.path;
			} finally {
				signal?.removeEventListener("abort", abort);
				pending.delete(id);
			}
		}
		if (kind !== 1 && (!cleanText(path) || path.length > maxPath || !isAbsolute(path) || utf8(path) > maxPath ||
			!path.toLowerCase().endsWith("." + extension))) return { status: "invalid_argument" };

		if (stopped) return { status: "closed" };
		if (view.isRemoved) return { status: "invalid_handle" };
		if (signal?.aborted) return { status: "cancelled" };
		const job = { id, kind, path: path ?? "", options: config ?? "" };
		const start = attempt(() => document === undefined
			? core.call<number>("electrobunStartWebviewOutputWithWake", job)
			: core.call<number>("electrobunStartWebviewOutputForDocumentWithWake", { ...job, document }));
		if (start.status !== "ok") return start;
		const token = start.value;
		if (!token) return { status: "failed" };
		const { status } = await collect(id, token, false, signal);
		return status === "ok" && path !== undefined ? { status, path } : { status };
	}

	/** Read bytes before releasing the job. A close or a navigation settles both destinations the same way. */
	function collect(id: number, token: number, memory: boolean, signal?: AbortSignal) {
		return new Promise<{ status: Status; data?: Uint8Array }>(resolve => {
			const abort = () => finish("cancelled");
			const finish: Pending["finish"] = reason => {
				if (pending.get(id)?.finish !== finish) return;
				if (reason) core.status("electrobunCancelWebviewOutput", { id, token });
				const result = core.status("electrobunReadWebviewOutput", { id, token });
				if (result === "would_block") return;
				pending.delete(id);
				signal?.removeEventListener("abort", abort);
				try {
					if (result === "ok" && memory) {
						const read = attempt(() => core.bytes("takeWebviewOutputBytes", { id, token }));
						resolve(read.status === "ok" && read.value.length ? { status: "ok", data: read.value } : { status: "failed" });
					} else {
						resolve({ status: reason && reason !== "cancelled" && result !== "ok" ? reason : result });
					}
				} finally {
					core.status("electrobunReleaseWebviewOutput", { id, token });
				}
			};
			pending.set(id, { finish });
			signal?.addEventListener("abort", abort, { once: true });
			// Completion may have raced registration or happened inline.
			finish(signal?.aborted ? "cancelled" : undefined);
		});
	}

	return {
		/** Electron asks for a PDF or PNG in memory. SDK exports continue to use a file destination. */
		async bytes(view: View, kind: 2 | 4, rect?: { x: number; y: number; width: number; height: number }): Promise<Uint8Array> {
			const { id } = view;
			if (stopped || view.isRemoved || pending.has(id)) throw new Error("The page is closed or busy");
			const token = core.call<number>("startWebviewOutputBytes", { id, kind, rect });
			const { status, data } = await collect(id, token, true);
			if (!data) throw new Error(`The page could not be saved: ${status}`);
			return data;
		},
		capabilities,
		run,
		/** A `webviewOutput` event of core. A job that ended may not be registered yet, so the look comes later. */
		wake() {
			if (queued) return;
			queued = true;
			microtask(() => {
				queued = false;
				for (const task of [...pending.values()]) task.finish();
			});
		},
		close(id: number) { pending.get(id)?.finish("invalid_handle"); },
		stop() {
			stopped = true;
			for (const task of [...pending.values()]) task.finish("closed");
		},
	};
}
