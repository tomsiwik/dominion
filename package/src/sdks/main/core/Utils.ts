// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import type { ClipboardContent, ClipboardFormat, ClipboardReadResult, ClipboardStatus } from "../proc/clipboard.ts";
export type { ClipboardContent, ClipboardFormat, ClipboardReadResult, ClipboardStatus } from "../proc/clipboard.ts";
import type { SaveAsOptions, SaveAsResult } from "../proc/saveAs.ts";
export type { SaveAsOptions, SaveAsResult } from "../proc/saveAs.ts";
import { loginItem, type LoginItemResult } from "../proc/lifecycle.ts";
export type { LifecycleStatus, LoginItemResult, LoginItemState } from "../proc/lifecycle.ts";
export { cancelQuitApproval, quit, quitAfterApproval, relaunch, requestQuitApproval, type QuitApproval } from "../proc/quit.ts";
import { statSync } from "cottontail:fs";
import { basename, join } from "cottontail:path";
import { bundle } from "../proc/bundle.ts";
import { clipboard, desktopRequest, hasNotificationCallbacks, openFilePanel, loginItemNative, saveAs as askWhereToSave } from "../proc/desktopNative.ts";
import { electrobunEventEmitter } from "../events/eventEmitter.ts";
import {
	normalizeNotificationOptions,
	subscribeNotificationClicks,
	type NotificationClick,
	type NotificationOptions,
} from "./notificationOptions.ts";
export type { NotificationClick, NotificationData, NotificationOptions } from "./notificationOptions.ts";

/**
 * Snapshot live BrowserWindow and GpuWindow IDs in ascending order, including
 * hidden windows. IDs are borrowed until close.
 */
export const listWindowIds = (): number[] | null => desktopRequest.listWindowIds();

export const moveToTrash = (path: string) => {
	return desktopRequest.moveToTrash({ path });
};

export const showItemInFolder = (path: string) => {
	return desktopRequest.showItemInFolder({ path });
};

/**
 * Open a URL in the default browser or appropriate application.
 * Works with http/https URLs, mailto: links, custom URL schemes, etc.
 *
 * @param url - The URL to open (e.g., "https://example.com", "mailto:test@example.com")
 * @returns true if the URL was opened successfully, false otherwise
 *
 * @example
 * // Open a website
 * openExternal("https://example.com");
 *
 * // Open an email
 * openExternal("mailto:support@example.com?subject=Help");
 *
 * // Open a custom URL scheme
 * openExternal("slack://open");
 */
export const openExternal = (url: string): boolean => {
	return desktopRequest.openExternal({ url });
};

/**
 * Open a file or folder with the default application.
 * For files, opens with the associated application (e.g., .pdf with PDF reader).
 * For folders, opens in the file manager.
 *
 * @param path - The absolute path to the file or folder
 * @returns true if the path was opened successfully, false otherwise
 *
 * @example
 * // Open a document with default app
 * openPath("/Users/me/Documents/report.pdf");
 *
 * // Open a folder in file manager
 * openPath("/Users/me/Downloads");
 */
export const openPath = (path: string): boolean => {
	return desktopRequest.openPath({ path });
};

export const setDockIconVisible = (visible: boolean): void => {
	desktopRequest.setDockIconVisible({ visible });
};

export const isDockIconVisible = (): boolean => {
	return desktopRequest.isDockIconVisible();
};

/**
 * Show a native desktop notification.
 *
 * @param options - Notification options
 * @param options.title - The title of the notification (required)
 * @param options.body - The main body text
 * @param options.subtitle - A subtitle (macOS shows this between title and body)
 * @param options.silent - If true, no sound will be played
 *
 * @example
 * // Simple notification
 * showNotification({ title: "Download Complete" });
 *
 * // Notification with body
 * showNotification({
 *   title: "New Message",
 *   body: "You have a new message from John"
 * });
 *
 * // Full notification
 * showNotification({
 *   title: "Reminder",
 *   subtitle: "Calendar Event",
 *   body: "Team meeting in 15 minutes",
 *   silent: false
 * });
 *
 * // Silent notification
 * showNotification({
 *   title: "Sync Complete",
 *   body: "All files have been synchronized",
 *   silent: true
 * });
 */
export const showNotification = (options: NotificationOptions): string => {
	const normalized = normalizeNotificationOptions(options);
	desktopRequest.showNotification(normalized);
	return normalized.id;
};

/** Listen for notification clicks while this process is running. */
export const onNotificationClick = (
	callback: (notification: NotificationClick) => void,
): (() => void) => subscribeNotificationClicks(electrobunEventEmitter, callback);

/** Implementation support; this does not indicate notification permission. */
export const notificationCapabilities = Object.freeze({
	get clickEvents() { return hasNotificationCallbacks(); },
	get foregroundPresentation() { return hasNotificationCallbacks(); },
});

/** Inspect this installed app's per-user login registration. */
export const getLoginItem = (): LoginItemResult => loginItem(loginItemNative.get);

/** A denied request may require approval in the operating system's settings. */
export const setLoginItem = (enabled: boolean): LoginItemResult => {
	if (typeof enabled !== "boolean") return { status: "invalid_argument", state: null };
	return loginItem(state => loginItemNative.set(enabled, state));
};

/**
 * Ask the user for a destination without writing the file. Only "ok" has a path.
 * Dismissal and abort return "cancelled". Closing the owner returns "invalid_handle".
 */
export const saveAs = (options: SaveAsOptions): Promise<SaveAsResult> => askWhereToSave(options);

export const openFileDialog = async (
	opts: {
		startingFolder?: string;
		allowedFileTypes?: string;
		canChooseFiles?: boolean;
		canChooseDirectory?: boolean;
		allowsMultipleSelection?: boolean;
	} = {},
): Promise<string[]> => {
	const optsWithDefault = {
		...{
			startingFolder: "~/",
			allowedFileTypes: "*",
			canChooseFiles: true,
			canChooseDirectory: true,
			allowsMultipleSelection: true,
		},
		...opts,
	};

	return openFilePanel(0, optsWithDefault);
};

export type MessageBoxOptions = {
	type?: "info" | "warning" | "error" | "question";
	title?: string;
	message?: string;
	detail?: string;
	buttons?: string[];
	defaultId?: number;
	cancelId?: number;
};

export type MessageBoxResponse = {
	response: number; // Index of the clicked button
};

/**
 * Shows a message box dialog and returns which button was clicked.
 * Similar to Electron's dialog.showMessageBox()
 *
 * @param opts - Options for the message box
 * @param opts.type - The type of dialog: "info", "warning", "error", or "question"
 * @param opts.title - The title of the dialog window
 * @param opts.message - The main message to display
 * @param opts.detail - Additional detail text (displayed smaller on some platforms)
 * @param opts.buttons - Array of button labels (e.g., ["OK", "Cancel"])
 * @param opts.defaultId - Index of the default button (focused on open)
 * @param opts.cancelId - Index of the button to trigger on Escape key or dialog close
 * @returns Promise resolving to an object with `response` (0-based button index clicked)
 *
 * @example
 * const { response } = await showMessageBox({
 *   type: "question",
 *   title: "Confirm",
 *   message: "Are you sure you want to delete this file?",
 *   buttons: ["Delete", "Cancel"],
 *   defaultId: 1,
 *   cancelId: 1
 * });
 * if (response === 0) {
 *   // User clicked Delete
 * }
 */
export const showMessageBox = async (
	opts: MessageBoxOptions = {},
): Promise<MessageBoxResponse> => {
	const {
		type = "info",
		title = "",
		message = "",
		detail = "",
		buttons = ["OK"],
		defaultId = 0,
		cancelId = -1,
	} = opts;

	const response = desktopRequest.showMessageBox({
		type,
		title,
		message,
		detail,
		buttons,
		defaultId,
		cancelId,
	});

	return { response };
};

// ============================================================================
// Clipboard API
// ============================================================================

/**
 * Read only the requested representation. Treat HTML and absolute file paths
 * as untrusted content. Missing formats return unavailable.
 */
export const clipboardRead = <F extends ClipboardFormat>(format: F): ClipboardReadResult<F> =>
	clipboard.read(format);

/**
 * Publish all formats together. Include text when writing HTML. Unsupported
 * combinations return unavailable without falling back to partial writes.
 */
export const clipboardWrite = (content: ClipboardContent): ClipboardStatus => clipboard.write(content);

/**
 * Read text from the system clipboard.
 * @returns The clipboard text, or null if no text is available
 */
export const clipboardReadText = (): string | null => {
	return desktopRequest.clipboardReadText();
};

/**
 * Write text to the system clipboard.
 * @param text - The text to write to the clipboard
 */
export const clipboardWriteText = (text: string): void => {
	desktopRequest.clipboardWriteText({ text });
};

export const screenCapture = {
	/** Whether the app currently has Screen Recording permission. */
	hasAccess: (): boolean => desktopRequest.hasScreenCaptureAccess(),
	/**
	 * Ask macOS for Screen Recording permission. Shows the system prompt the
	 * first time; afterwards the user must grant it in System Settings →
	 * Privacy & Security → Screen Recording (and relaunch the app).
	 */
	requestAccess: (): boolean => desktopRequest.requestScreenCaptureAccess(),
	/** Open the Screen Recording pane of System Settings (macOS). */
	openSettings(): void {
		openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture");
	},
};

/**
 * Read image from the system clipboard as PNG data.
 * @returns PNG bytes, or null if no image is available.
 */
export const clipboardReadImage = (): Uint8Array | null => {
	return desktopRequest.clipboardReadImage();
};

/**
 * Write PNG image data to the system clipboard.
 * @param pngData - PNG image data as Uint8Array
 */
export const clipboardWriteImage = (pngData: Uint8Array): void => {
	desktopRequest.clipboardWriteImage({ pngData });
};

/**
 * Clear the system clipboard.
 */
export const clipboardClear = (): void => {
	desktopRequest.clipboardClear();
};

/**
 * Get the available formats in the clipboard.
 * @returns Array of format names (e.g., ["text", "image", "files", "html"])
 */
export const clipboardAvailableFormats = (): string[] => {
	return desktopRequest.clipboardAvailableFormats();
};

// ============================================================================
// Paths API: the user's folders and the app's own
// ============================================================================

interface RuntimeVersionInfo {
	identifier: string;
	channel: string;
	version?: string;
	hash?: string;
	name?: string;
	displayName?: string;
}

function safeManagedRootName(value: unknown): value is string {
	return typeof value === "string" && value.length > 0 && value.length <= 256 && value !== "." && value !== ".." &&
		!/[\u0000-\u001f\u007f/\\]/.test(value);
}

function isRegularManagedFile(path: string): boolean {
	try { return statSync(path).isFile(); } catch { return false; }
}

/** Resolve the physical v1/v2 root leaf used by app-scoped data paths. Dominion runs on macOS only. */
export function resolveInstalledRootNameForPaths(
	info: RuntimeVersionInfo,
	platform: "macos",
	_executablePath: string,
	appDataRoot: string,
	regularFileProbe: (path: string) => boolean = isRegularManagedFile,
): string {
	if (
		platform !== "macos" ||
		!safeManagedRootName(info.identifier) ||
		!["stable", "canary", "dev"].includes(info.channel)
	) {
		return "";
	}
	const identifierRoot = join(appDataRoot, info.identifier);
	const candidateNames: string[] = [info.channel];
	if (safeManagedRootName(info.name)) candidateNames.push(info.name);
	if (safeManagedRootName(info.displayName)) {
		candidateNames.push(
			info.channel === "stable"
				? info.displayName
				: `${info.displayName}-${info.channel}`,
		);
	}
	const candidates = [...new Set(candidateNames)].filter(safeManagedRootName);
	if (typeof info.hash === "string" && /^[a-z0-9]{1,13}$/.test(info.hash)) {
		const retainedRoot = candidates.find((name) =>
			regularFileProbe(
				join(identifierRoot, name, "self-extraction", `${info.hash}.tar`),
			),
		);
		if (retainedRoot) return retainedRoot;
	}
	const manifestRoot = candidates.find((name) =>
		regularFileProbe(join(identifierRoot, name, ".electrobun-uninstall.json")),
	);
	return manifestRoot ?? info.channel;
}

let folders: ReturnType<typeof desktopRequest.userFolders> | undefined;
const userFolders = () => (folders ??= desktopRequest.userFolders());
const inHome = (...parts: string[]) => join(userFolders().home, ...parts);

/** The app's folder inside `root`, named as its folder in Application Support is. */
function appFolder(root: string): string {
	const app = bundle();
	return app ? join(root, app.version.identifier, basename(app.dataFolder)) : root;
}

export const paths = {
	get home(): string { return userFolders().home; },
	get appData(): string { return inHome("Library", "Application Support"); },
	get config(): string { return inHome("Library", "Application Support"); },
	get cache(): string { return inHome("Library", "Caches"); },
	get temp(): string { return userFolders().temp; },
	get logs(): string { return inHome("Library", "Logs"); },
	get documents(): string { return inHome("Documents"); },
	get downloads(): string { return inHome("Downloads"); },
	get desktop(): string { return inHome("Desktop"); },
	get pictures(): string { return inHome("Pictures"); },
	get music(): string { return inHome("Music"); },
	get videos(): string { return inHome("Movies"); },
	get userData(): string { return appFolder(paths.appData); },
	get userCache(): string { return appFolder(paths.cache); },
	get userLogs(): string { return appFolder(paths.logs); },
};
