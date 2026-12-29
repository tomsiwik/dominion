import { existsSync } from "cottontail:fs";
import { moveToTrash, openExternal, openPath, showItemInFolder } from "../sdks/main/core/Utils.ts";
import { desktopRequest } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";
import { unsupported } from "./unsupported.ts";

export const shell = complete({
	async openExternal(address: string, o: Electron.OpenExternalOptions = {}): Promise<void> {
		if (typeof address !== "string") throw new TypeError("url must be a string");
		if (!/^[a-z][a-z\d+.-]*:/i.test(address)) throw new Error("Invalid URL");
		if (o.activate === false) unsupported("shell.openExternal: activate: false");
		if (!openExternal(address)) throw new Error("Failed to open: no application took the address");
	},
	/** An empty text, or what went wrong */
	async openPath(path: string): Promise<string> { return existsSync(path) && openPath(path) ? "" : "Failed to open path"; },
	showItemInFolder(path: string): void { showItemInFolder(path); },
	async trashItem(path: string): Promise<void> {
		if (!existsSync(path)) throw new Error("Failed to move item to trash: it doesn't exist");
		if (!moveToTrash(path)) throw new Error("Failed to move item to trash");
	},
	beep(): void { desktopRequest.systemBeep(); },
}, "Shell", []);
