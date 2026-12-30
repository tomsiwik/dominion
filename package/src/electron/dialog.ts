import { statSync } from "cottontail:fs";
import { basename, dirname, isAbsolute } from "cottontail:path";
import { desktopRequest, messagePanel, openFilePanel, saveDialog, saveDialogSync } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";
import { host } from "./host.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";

/** Every dialog takes an optional window first. */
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
function properties(list: unknown): string[] {
	if (list === undefined) return [];
	if (!Array.isArray(list)) throw new TypeError("Properties must be an array");
	return list;
}
const pathTexts = { title: "Title", buttonLabel: "Button label", defaultPath: "Default path", message: "Message" };

function openOptions(api: string, o: Electron.OpenDialogOptions) {
	texts(o, pathTexts);
	refuseOptions(api, o, ["securityScopedBookmarks"]);
	const p = properties(o.properties ?? ["openFile"]), directories = p.includes("openDirectory");
	return {
		startingFolder: place(o.defaultPath).folder, allowedFileTypes: endings(o.filters).join(",") || "*",
		canChooseFiles: p.includes("openFile") || !directories, canChooseDirectory: directories, allowsMultipleSelection: p.includes("multiSelections"),
		buttonLabel: o.buttonLabel, panelMessage: o.message, showsHiddenFiles: p.includes("showHiddenFiles"), canCreateDirectories: p.includes("createDirectory"),
		treatPackageAsDirectory: p.includes("treatPackageAsDirectory"), noResolveAliases: p.includes("noResolveAliases"),
	};
}

function saveOptions(api: string, windowId: number, o: Electron.SaveDialogOptions) {
	texts(o, { ...pathTexts, nameFieldLabel: "Name field label" });
	refuseOptions(api, o, ["securityScopedBookmarks"]);
	const p = properties(o.properties), { folder, name } = place(o.defaultPath);
	return {
		windowId, folder, filename: name, extensions: endings(o.filters),
		buttonLabel: o.buttonLabel, panelMessage: o.message, showsHiddenFiles: p.includes("showHiddenFiles"),
		canCreateDirectories: p.includes("createDirectory") || undefined, treatPackageAsDirectory: p.includes("treatPackageAsDirectory"),
		nameFieldLabel: o.nameFieldLabel, showsTagField: o.showsTagField,
	};
}

function boxOptions(api: string, o: Partial<Electron.MessageBoxOptions>) {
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
	return { type, title: message, message: "", detail, buttons: all, defaultId: all[defaultId] === undefined ? 0 : defaultId, cancelId, checkboxLabel, checkboxChecked };
}

function boxResult(cancelId: number, answer: { response: number; checked: boolean }): Electron.MessageBoxReturnValue {
	return { response: answer.response < 0 ? Math.max(cancelId, 0) : answer.response, checkboxChecked: answer.checked };
}

function box(api: string, o: Partial<Electron.MessageBoxOptions>): Electron.MessageBoxReturnValue {
	const p = boxOptions(api, o);
	const answer = p.checkboxLabel ? desktopRequest.messageBoxWithCheckbox({ ...p, checkboxLabel: p.checkboxLabel }) : { response: desktopRequest.showMessageBox(p), checked: p.checkboxChecked };
	return boxResult(p.cancelId, answer);
}

/** macOS doesn't show `title` in any of these. */
export const dialog = complete({
	async showOpenDialog(a?: unknown, b?: Electron.OpenDialogOptions) {
		const [parent, o] = parse(a, b);
		const filePaths = await openFilePanel(parent ?? 0, openOptions("dialog.showOpenDialog", o));
		return { canceled: !filePaths.length, filePaths };
	},
	showOpenDialogSync(a?: unknown, b?: Electron.OpenDialogOptions): string[] | undefined {
		const paths = desktopRequest.openFileDialog(openOptions("dialog.showOpenDialogSync", parse(a, b)[1]));
		return paths.length ? paths : undefined;
	},
	async showSaveDialog(a?: unknown, b?: Electron.SaveDialogOptions) {
		const api = "dialog.showSaveDialog", [parent, o] = parse(a, b);
		const answer = await saveDialog(saveOptions(api, parent ?? 0, o));
		if (answer.status === "ok") return { canceled: false, filePath: answer.path };
		if (answer.status === "cancelled" || answer.status === "invalid_handle" || answer.status === "closed") return { canceled: true, filePath: "" };
		throw new Error(`${api} failed (${answer.status})`);
	},
	showSaveDialogSync(a?: unknown, b?: Electron.SaveDialogSyncOptions) {
		const [parent, o] = parse(a, b);
		return saveDialogSync(saveOptions("dialog.showSaveDialogSync", parent ?? 0, o));
	},
	async showMessageBox(a?: unknown, b?: Electron.MessageBoxOptions) {
		const [parent, o] = parse(a, b);
		// AppKit only supports a non-blocking alert as a sheet.
		if (parent === undefined && !o.signal?.aborted) return box("dialog.showMessageBox", o);
		const p = boxOptions("dialog.showMessageBox", o);
		return boxResult(p.cancelId, await messagePanel(parent ?? 0, p, o.signal));
	},
	showMessageBoxSync(a?: unknown, b?: Electron.MessageBoxSyncOptions): number { return box("dialog.showMessageBoxSync", parse(a, b)[1]).response; },
	showErrorBox(title: string, content: string): void {
		if (typeof title !== "string" || typeof content !== "string") throw new TypeError("title and content must be strings");
		box("dialog.showErrorBox", { type: "error", message: title, detail: content });
	},
}, "Dialog", []);
