// What a page does that the main process hears about: console messages and the context menu. The page's half of isolate.ts calls
// `watchConsole`, since each JavaScript world has a console of its own. Everything here comes from the page and may be false.

export type Log = [level: number, message: string, line: number, source: string];

/** Tells `send` what the page logs, and errors it doesn't catch. The console works as before. */
export function watchConsole(send: (...log: Log) => void): void {
	const { apply } = Reflect, { defineProperty } = Object;
	const text = (v: unknown): string => { try { return typeof v === "symbol" ? "Symbol()" : `${v}`; } catch { return "[object]"; } };
	let busy = false;
	const report = (...log: Log): void => {
		// Sending may log too, in a page that has changed its built-ins.
		if (busy) return;
		busy = true;
		try { send(...log); } catch {} finally { busy = false; }
	};
	for (const [name, level] of [["debug", 0], ["log", 1], ["info", 1], ["warn", 2], ["error", 3]] as const) {
		const own = console[name];
		defineProperty(console, name, { configurable: true, writable: true, enumerable: true, value: (...args: unknown[]): void => {
			apply(own, console, args);
			let message = "";
			for (let i = 0; i < args.length; i++) message += (i ? " " : "") + text(args[i]);
			// The first line of the stack is this function, the second is who logged.
			const place = /^(?:.*@)?(.*):(\d+):\d+$/.exec(`${new Error().stack}`.split("\n")[1] ?? "");
			report(level, message, place ? Number(place[2]) : 0, place ? place[1]! : "");
		} });
	}
	window.addEventListener("error", (e) => { if (e.message) report(3, `Uncaught ${text(e.message)}`, e.lineno || 0, text(e.filename ?? "")); });
	window.addEventListener("unhandledrejection", (e) => report(3, `Uncaught (in promise) ${text(e.reason)}`, 0, location.href));
}

/** Electron shows no context menu of its own, so WebKit's is held back unless the page has done that itself. */
export function watchContextMenu(send: (params: object) => void): void {
	let seen: Event | undefined;
	const told = (e: MouseEvent, path = e.composedPath()): void => {
		seen = e;
		// The page shows its own menu.
		if (e.defaultPrevented) return;
		e.preventDefault();
		send(describe(e, path));
	};
	window.addEventListener("contextmenu", (e) => {
		if (!e.isTrusted) return;
		// A page that stops the event keeps it from the listener below. Then WebKit's menu shows too.
		const path = e.composedPath();
		setTimeout(() => { if (seen !== e) told(e, path); }, 0);
	}, true);
	// Only the user asks for a menu.
	window.addEventListener("contextmenu", (e) => { if (e.isTrusted) told(e); });
}

/** A field named "title" takes the place of its form's title, and an image that of a property of the document. */
function describe(e: MouseEvent, nodes: EventTarget[]): object {
	const path = nodes.filter((node): node is Element => node instanceof Element), target = path[0];
	const find = <T extends Element>(type: new () => T): T | undefined => path.find((node): node is T => node instanceof type);
	const link = find(HTMLAnchorElement), image = target instanceof HTMLImageElement ? target : undefined, media = target instanceof HTMLMediaElement ? target : undefined;
	const field = target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/.test(target.type)) ? target : undefined;
	const isEditable = field ? !field.disabled && !field.readOnly : target instanceof HTMLElement && target.isContentEditable === true;
	const secret = field?.type === "password";
	const chosen = field ? (secret ? "" : field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)) : String(getSelection() ?? "");
	const some = chosen !== "" || (secret && field!.selectionStart !== field!.selectionEnd);
	const kind = target instanceof HTMLTextAreaElement ? "text-area" : target instanceof HTMLInputElement ? (/^(submit|reset)$/.test(target.type) ? `${target.type}-button` : `input-${target.type}`)
		: target instanceof HTMLButtonElement ? `${target.type}-button` : target instanceof HTMLSelectElement ? target.type : "none";
	const titled = path.find((node) => node instanceof HTMLElement && node.title && typeof node.title === "string") as HTMLElement | undefined;
	return {
		x: Math.round(e.clientX), y: Math.round(e.clientY), linkURL: link?.href ?? "", linkText: link?.innerText ?? "", pageURL: location.href, frameURL: "",
		srcURL: image?.currentSrc || media?.currentSrc || "", mediaType: image ? "image" : target instanceof HTMLVideoElement ? "video" : media ? "audio" : target instanceof HTMLCanvasElement ? "canvas" : "none",
		hasImageContents: !!image && image.complete && image.naturalWidth > 0, isEditable, selectionText: chosen, titleText: titled?.title ?? "", altText: image?.alt ?? "", suggestedFilename: "",
		misspelledWord: "", dictionarySuggestions: [], frameCharset: typeof document.characterSet === "string" ? document.characterSet : "", formControlType: kind,
		spellcheckEnabled: target instanceof HTMLElement && target.spellcheck === true, menuSourceType: e.button === 2 || e.ctrlKey ? "mouse" : "keyboard",
		editFlags: {
			canUndo: isEditable, canRedo: isEditable, canCut: isEditable && some && !secret, canCopy: some && !secret, canPaste: isEditable, canDelete: isEditable && some, canSelectAll: true, canEditRichly: !field && isEditable,
		},
	};
}
