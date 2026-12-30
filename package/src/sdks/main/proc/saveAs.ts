// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { isAbsolute } from "cottontail:path";
import { attempt, type Core } from "./answers.ts";
import { cleanText, maxPath, utf8, validPath, type FilePathResult } from "./filePaths.ts";

/** Not in Electrobun: how an open or a save panel looks. What is left out is up to the system. */
export type PanelLook = {
	/** The text of the button that confirms. */
	buttonLabel?: string;
	/** A text above the files. */
	panelMessage?: string;
	showsHiddenFiles?: boolean;
	/** Whether the user can make folders. */
	canCreateDirectories?: boolean;
	treatPackageAsDirectory?: boolean;
};

export type SaveAsOptions = {
	/** ID of the live BrowserWindow or GpuWindow that owns the dialog. */
	windowId: number;
	/** Absolute starting directory. */
	folder?: string;
	/** Suggested name without any directory components. */
	filename?: string;
	/** Extension hints without leading dots, e.g. ["txt", "tar.gz"]. */
	extensions?: readonly string[];
	nameFieldLabel?: string;
	showsTagField?: boolean;
	signal?: AbortSignal;
} & PanelLook;

export type SaveAsResult = FilePathResult;

function validate({ windowId, folder = "", filename = "", extensions = [], buttonLabel, panelMessage, showsHiddenFiles, canCreateDirectories, treatPackageAsDirectory, nameFieldLabel, showsTagField }: SaveAsOptions, standalone: boolean) {
	if (!Number.isInteger(windowId) || windowId < (standalone ? 0 : 1) || windowId > 0xffffffff ||
		!cleanText(folder) || folder.length > maxPath || (folder && !isAbsolute(folder)) ||
		!cleanText(filename) || filename.length > 255 || filename === "." || filename === ".." ||
		/[\x00-\x1f\x7f/\\:]/.test(filename) ||
		!Array.isArray(extensions) || extensions.length > 32 ||
		utf8(folder) > maxPath || utf8(filename) > 255) return;
	for (const ext of extensions) {
		if (typeof ext !== "string" || ext.length > 63 || !/^[a-zA-Z0-9_+-]+(?:\.[a-zA-Z0-9_+-]+)*$/.test(ext)) return;
	}
	return { window: windowId, folder, filename, extensions: extensions.join(","), buttonLabel, panelMessage, showsHiddenFiles, canCreateDirectories, treatPackageAsDirectory, nameFieldLabel, showsTagField };
}

export function createSaveDialogs(core: Core) {
	type Reason = "completed" | "abort" | "invalid_handle" | "closed";
	const pending = new Map<string, { window: number; finish: (reason: Reason) => void }>();

	async function start(options: SaveAsOptions, standalone: boolean): Promise<SaveAsResult> {
		const input = options && validate(options, standalone);
		if (!input) return { status: "invalid_argument" };
		const { signal } = options;
		if (signal !== undefined && (!signal || typeof signal.addEventListener !== "function" ||
			typeof signal.removeEventListener !== "function")) return { status: "invalid_argument" };
		if (signal?.aborted) return { status: "cancelled" };
		const started = attempt(() => core.call<{ token: string }>(standalone ? "saveDialog" : "electrobunSaveAsWithWake", input));
		if (started.status !== "ok") return started;
		const args = { window: input.window, token: started.value.token };
		return new Promise<SaveAsResult>((resolve) => {
			function abort() { finish("abort"); }
			const finish = (reason: Reason) => {
				if (!pending.has(args.token)) return;
				if (reason !== "completed") core.status("electrobunCancelSaveAs", args);
				let result: SaveAsResult;
				if (reason === "closed" || reason === "invalid_handle") result = { status: reason };
				else {
					// Cancellation is synchronous. A selection may already have won.
					const read = attempt(() => core.call<{ path: string }>("electrobunReadSaveAs", args));
					if (read.status === "would_block") return;
					if (read.status !== "ok") result = read;
					else result = validPath(read.value.path) ? { status: "ok", path: read.value.path } : { status: "failed" };
				}
				pending.delete(args.token);
				signal?.removeEventListener("abort", abort);
				core.status("electrobunReleaseSaveAs", args);
				resolve(result);
			};
			pending.set(args.token, { window: args.window, finish });
			signal?.addEventListener("abort", abort, { once: true });
		});
	}

	return {
		saveAs: (options: SaveAsOptions) => start(options, false),
		saveDialog: (options: SaveAsOptions) => start(options, true),
		saveDialogSync(options: SaveAsOptions) {
			const input = validate(options, true);
			if (!input) throw new TypeError("Invalid folder, name or extensions");
			return core.call<string | null>("saveDialogSync", input) ?? undefined;
		},
		/** A `save-as-ready` event. */
		ready(token: string) { pending.get(token)?.finish("completed"); },
		close(window: number) {
			for (const dialog of [...pending.values()]) if (dialog.window === window) dialog.finish("invalid_handle");
		},
		stop() {
			for (const dialog of [...pending.values()]) dialog.finish("closed");
		},
	};
}
