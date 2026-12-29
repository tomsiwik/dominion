import { statSync } from "cottontail:fs";
import { basename, dirname, isAbsolute } from "cottontail:path";
import { listWindowIds, saveAs } from "../sdks/main/core/Utils.ts";
import { desktopRequest } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";
import { host } from "./host.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";

/** Every dialog takes an optional window first. Only a save dialog belongs to it: core shows the others for the whole app. */
function parse<T extends object>(a: unknown, b?: T): [number | undefined, T] {
	if (!host.isReady()) throw new Error("dialog module can only be used after app is ready");
	const parent = host.windowOf(a);
	return [parent, (parent === undefined && a ? a : b ?? {}) as T];
}
function texts(o: any, names: Record<string, string>): void {
	for (const k in names) if (o[k] !== undefined && typeof o[k] !== "string") throw new TypeError(`${names[k]} must be a string`);
}
/** The endings of all filters together, since core's panels have no list to choose one from. */
function endings(filters: Electron.FileFilter[] = []): string[] {
	const all = filters.flatMap((f) => f.extensions.map((e) => e.replace(/^\./, "")));
	return all.includes("*") ? [] : [...new Set(all)];
}
function place(path: string | undefined): { folder: string; name: string } {
	if (!path) return { folder: "", name: "" };
	try { if (statSync(path).isDirectory()) return { folder: path, name: "" }; } catch { /* A file to be made */ }
	return { folder: isAbsolute(path) ? dirname(path) : "", name: basename(path) };
}
function properties(api: string, list: unknown, refused: string[]): string[] {
	if (list === undefined) return [];
	if (!Array.isArray(list)) throw new TypeError("Properties must be an array");
	for (const p of list) if (refused.includes(p)) unsupported(`${api}: the property '${p}'`);
	return list;
}
const pathTexts = { title: "Title", buttonLabel: "Button label", defaultPath: "Default path", message: "Message" };

function open(api: string, o: Electron.OpenDialogOptions): string[] {
	texts(o, pathTexts);
	refuseOptions(api, o, ["securityScopedBookmarks"]);
	const p = properties(api, o.properties ?? ["openFile"], ["noResolveAliases", "treatPackageAsDirectory"]), directories = p.includes("openDirectory");
	return desktopRequest.openFileDialog({
		startingFolder: place(o.defaultPath).folder, allowedFileTypes: endings(o.filters).join(",") || "*",
		canChooseFiles: p.includes("openFile") || !directories, canChooseDirectory: directories, allowsMultipleSelection: p.includes("multiSelections"),
		buttonLabel: o.buttonLabel, panelMessage: o.message, showsHiddenFiles: p.includes("showHiddenFiles"), canCreateDirectories: p.includes("createDirectory"),
	});
}

/** Shows a box. */
function box(api: string, o: Partial<Electron.MessageBoxOptions>): Electron.MessageBoxReturnValue {
	const { type = "none", title, message = "", detail = "", buttons = [], defaultId = 0, checkboxLabel, checkboxChecked = false } = o;
	if (!["none", "info", "question", "warning", "error"].includes(type)) throw new TypeError("Invalid message box type");
	if (!Array.isArray(buttons)) throw new TypeError("Buttons must be an array");
	texts({ title, message, detail, checkboxLabel }, { title: "Title", message: "Message", detail: "Detail", checkboxLabel: "checkboxLabel" });
	if (checkboxChecked && !checkboxLabel) throw new Error("checkboxChecked requires that checkboxLabel also be passed");
	refuseOptions(api, o, ["icon", "textWidth"]);
	const all = (buttons.length ? buttons : ["OK"]).map((b) => (o.normalizeAccessKeys ? String(b).replace(/&(.)/g, "$1") : String(b)));
	if (all.some((b) => !b.trim())) unsupported(`${api}: a button without a text`);
	// Without a cancelId, Electron takes the first button called Cancel or No.
	const cancelId = o.cancelId ?? all.findIndex((b) => /^(cancel|no)$/i.test(b));
	// Core's title is the bold text.
	const p = { type, title: message, message: "", detail, buttons: all, defaultId: all[defaultId] === undefined ? 0 : defaultId, cancelId };
	const answer = checkboxLabel ? desktopRequest.messageBoxWithCheckbox({ ...p, checkboxLabel, checkboxChecked }) : { response: desktopRequest.showMessageBox(p), checked: checkboxChecked };
	return { response: answer.response < 0 ? Math.max(cancelId, 0) : answer.response, checkboxChecked: answer.checked };
}

/** macOS doesn't show `title` in any of these. */
export const dialog = complete({
	async showOpenDialog(a?: unknown, b?: Electron.OpenDialogOptions) {
		const filePaths = open("dialog.showOpenDialog", parse(a, b)[1]);
		return { canceled: !filePaths.length, filePaths };
	},
	showOpenDialogSync(a?: unknown, b?: Electron.OpenDialogOptions): string[] | undefined {
		const paths = open("dialog.showOpenDialogSync", parse(a, b)[1]);
		return paths.length ? paths : undefined;
	},
	async showSaveDialog(a?: unknown, b?: Electron.SaveDialogOptions) {
		const api = "dialog.showSaveDialog", [parent, o] = parse(a, b);
		texts(o, pathTexts);
		refuseOptions(api, o, ["nameFieldLabel", "showsTagField", "securityScopedBookmarks"]);
		const p = properties(api, o.properties, ["treatPackageAsDirectory"]);
		const windowId = parent ?? host.windowOf(host.focusedWindow()) ?? listWindowIds()?.[0];
		if (windowId === undefined) unsupported(api, "it needs an open window");
		const { folder, name } = place(o.defaultPath);
		const answer = await saveAs({ windowId, folder, filename: name, extensions: endings(o.filters),
			buttonLabel: o.buttonLabel, panelMessage: o.message, showsHiddenFiles: p.includes("showHiddenFiles"), canCreateDirectories: p.includes("createDirectory") || undefined,
		});
		if (answer.status === "ok") return { canceled: false, filePath: answer.path };
		if (answer.status === "cancelled" || answer.status === "invalid_handle" || answer.status === "closed") return { canceled: true, filePath: "" };
		throw new Error(`${api} failed (${answer.status})`);
	},
	async showMessageBox(a?: unknown, b?: Electron.MessageBoxOptions) {
		const o = parse(a, b)[1];
		if (o.signal?.aborted) return { response: o.cancelId ?? 0, checkboxChecked: o.checkboxChecked ?? false };
		// The box holds the script until it is closed, so nothing could abort it.
		refuseOptions("dialog.showMessageBox", o, ["signal"]);
		return box("dialog.showMessageBox", o);
	},
	showMessageBoxSync(a?: unknown, b?: Electron.MessageBoxSyncOptions): number { return box("dialog.showMessageBoxSync", parse(a, b)[1]).response; },
	showErrorBox(title: string, content: string): void {
		if (typeof title !== "string" || typeof content !== "string") throw new TypeError("title and content must be strings");
		box("dialog.showErrorBox", { type: "error", message: title, detail: content });
	},
}, "Dialog", []);
