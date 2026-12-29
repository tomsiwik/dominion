// The command format is from Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// What a UIDocument draws on. Electrobun calls its own native library here; Dominion's renderer implements this in renderer.ts.

/** An element's border box in window content coordinates (CSS px). */
export interface UIRect {
	x: number;
	y: number;
	width: number;
	height: number;
	/** false when the element is removed, display:none, hidden, or empty */
	visible: boolean;
}

export const Op = {
	createElement: 1,
	createText: 2,
	insertBefore: 3,
	remove: 4,
	destroy: 5,
	setAttribute: 6,
	removeAttribute: 7,
	setText: 8,
	setStyle: 9,
	listen: 10,
	unlisten: 11,
	createComment: 12,
	setValue: 13,
	focus: 14,
} as const;
export type Op = (typeof Op)[keyof typeof Op];

export const EVENT_NAMES = [
	"pointerdown", "pointerup", "pointermove", "pointerenter", "pointerleave", "pointerover", "pointerout",
	"click", "dblclick", "contextmenu", "wheel", "scroll", "keydown", "keyup", "input", "change", "focus",
	"blur", "focusin", "focusout", "submit", "toggle", "beforeinput", "compositionstart", "compositionupdate",
	"compositionend", "resize",
];

export type UICommand =
	| { op: "createElement"; id: number; tag: string }
	| { op: "createText"; id: number; text: string }
	| { op: "createComment"; id: number }
	/** `before` 0 is the end */
	| { op: "insertBefore"; parent: number; id: number; before: number }
	| { op: "remove" | "destroy"; id: number }
	| { op: "setAttribute"; id: number; name: string; value: string }
	| { op: "removeAttribute"; id: number; name: string }
	| { op: "setText"; id: number; text: string }
	/** an empty `value` removes the property */
	| { op: "setStyle"; id: number; name: string; value: string }
	| { op: "listen" | "unlisten"; id: number; type: string }
	| { op: "setValue"; id: number; value: string }
	/** 0 takes the focus away */
	| { op: "focus"; id: number };

/** Something the user did, for one listening element. All elements that hear one event share its `serial`. */
export interface UIBackendEvent {
	kind: "event";
	type: string;
	serial: number;
	target: number;
	current: number;
	x: number;
	y: number;
	button: number;
	/** 1 shift, 2 control, 4 option, 8 command */
	modifiers: number;
	detail: number;
	deltaX: number;
	deltaY: number;
	key: string;
	data: string;
}
export type UIBackendMessage =
	| UIBackendEvent
	| { kind: "handler"; name: string; args: unknown[] }
	| { kind: "rect"; id: number; rect: UIRect };

/** Nodes go by the numbers the document gave them. 1 is the body. */
export interface UIBackend {
	/** Commands as CommandBuffer writes them. Valid during the call only. */
	apply(commands: Uint8Array): void;
	value(id: number): string;
	checked(id: number): boolean;
	rect(id: number): { x: number; y: number; width: number; height: number };
	scrollIntoView(id: number): void;
	appendHtml(id: number, html: string): void;
	/** False when there is no such element. Turning it on again reports the current rect again. */
	watchRect(id: number, on: boolean): boolean;
	/** Takes what happened since the last call. */
	poll(): UIBackendMessage[];
}

const decoder = new TextDecoder();

/** Reads a command buffer. */
export function decodeCommands(bytes: Uint8Array): UICommand[] {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const out: UICommand[] = [];
	let at = 0;
	const u32 = () => {
		at += 4;
		return view.getUint32(at - 4, true);
	};
	const str = () => {
		const length = u32();
		at += length;
		return decoder.decode(bytes.subarray(at - length, at));
	};
	while (at < bytes.length) {
		const op = bytes[at++];
		const id = u32();
		switch (op) {
			case Op.createElement: out.push({ op: "createElement", id, tag: str() }); break;
			case Op.createText: out.push({ op: "createText", id, text: str() }); break;
			case Op.createComment: out.push({ op: "createComment", id }); break;
			case Op.insertBefore: out.push({ op: "insertBefore", parent: id, id: u32(), before: u32() }); break;
			case Op.remove: out.push({ op: "remove", id }); break;
			case Op.destroy: out.push({ op: "destroy", id }); break;
			case Op.setAttribute: out.push({ op: "setAttribute", id, name: str(), value: str() }); break;
			case Op.removeAttribute: out.push({ op: "removeAttribute", id, name: str() }); break;
			case Op.setText: out.push({ op: "setText", id, text: str() }); break;
			case Op.setStyle: out.push({ op: "setStyle", id, name: str(), value: str() }); break;
			case Op.listen: out.push({ op: "listen", id, type: EVENT_NAMES[bytes[at++]!]! }); break;
			case Op.unlisten: out.push({ op: "unlisten", id, type: EVENT_NAMES[bytes[at++]!]! }); break;
			case Op.setValue: out.push({ op: "setValue", id, value: str() }); break;
			case Op.focus: out.push({ op: "focus", id }); break;
			default: throw new Error(`Unknown UI command ${op} at byte ${at - 5}`);
		}
	}
	return out;
}

/** Draws nothing: keeps the commands, and answers with what a test puts in. */
export class RecordingBackend implements UIBackend {
	commands: UICommand[] = [];
	/** How often commands came */
	batches = 0;
	values = new Map<number, string>();
	checks = new Map<number, boolean>();
	rects = new Map<number, { x: number; y: number; width: number; height: number }>();
	watched = new Set<number>();
	calls: unknown[][] = [];
	queue: UIBackendMessage[] = [];

	apply(bytes: Uint8Array) {
		this.batches++;
		this.commands.push(...decodeCommands(bytes));
	}
	/** Forgets the commands so far, and returns them. */
	take(): UICommand[] {
		return this.commands.splice(0);
	}
	value(id: number) {
		return this.values.get(id) ?? "";
	}
	checked(id: number) {
		return this.checks.get(id) ?? false;
	}
	rect(id: number) {
		return this.rects.get(id) ?? { x: 0, y: 0, width: 0, height: 0 };
	}
	scrollIntoView(id: number) {
		this.calls.push(["scrollIntoView", id]);
	}
	appendHtml(id: number, html: string) {
		this.calls.push(["appendHtml", id, html]);
	}
	watchRect(id: number, on: boolean) {
		if (on && !this.rects.has(id)) return false;
		if (on) this.watched.add(id);
		else this.watched.delete(id);
		return true;
	}
	poll() {
		return this.queue.splice(0);
	}
	/** Queues an event for the document's next `pump`. */
	emit(type: string, current: number, more: Partial<UIBackendEvent> = {}) {
		this.queue.push({ kind: "event", type, serial: 1, target: current, current, x: 0, y: 0, button: 0, modifiers: 0, detail: 0, deltaX: 0, deltaY: 0, key: "", data: "", ...more });
	}
}

/** A backend that shows its page in a GPU view, and what UI asks of it. */
export interface UIHost extends UIBackend {
	/** Called when `poll` has something. */
	onmessages: (() => void) | null;
	addStylesheet(css: string): number;
	removeStylesheet(handle: number): void;
	setDark(dark: boolean): void;
	/** Frames shown so far */
	readonly frames: number;
	/** Asks for one more frame. */
	requestFrame(): void;
	/** Lines "role|name|value|flags" */
	accessibility(): string[];
	/** Premultiplied RGBA. Throws where the renderer can't draw the page again. */
	pixel(x: number, y: number): [number, number, number, number];
	/** Input as a test makes it: 1 down, 2 move, 3 up, 4 wheel. `modifiers` as in UIBackendEvent. */
	mouse(kind: 1 | 2 | 3 | 4, x: number, y: number, modifiers: number, dx?: number, dy?: number): void;
	key(key: string, modifiers: number): void;
	/** Types text into the field with the focus. */
	text(text: string): void;
	close(): void;
}
