import { onNotificationClick, showNotification } from "../sdks/main/core/Utils.ts";
import { desktopRequest, onNotificationClose } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";

/** Those on screen, or in Notification Center, since this program began. */
const shown = new Map<string, Notification>();
onNotificationClick(({ id }) => shown.get(id)?.emit("click", event()));
onNotificationClose(({ id }) => closed(id));
function closed(id: string): void {
	const n = shown.get(id);
	shown.delete(id);
	n?.emit("close", event());
}

/** Properties that have one value in Dominion. Setting that value again works, and any other throws. */
function fixedFields<T extends object>(target: T, api: string, values: Record<string, unknown>): T {
	for (const [name, value] of Object.entries(values)) Object.defineProperty(target, name, {
		configurable: true, enumerable: true, get: () => value,
		set: (v) => { if (v !== value) unsupported(`${api}.${name} = ${JSON.stringify(v)}`); },
	});
	return target;
}

export class Notification extends EventEmitter {
	readonly id: string;
	title: string;
	subtitle: string;
	body: string;
	silent: boolean;
	constructor(o: Electron.NotificationConstructorOptions = {}) {
		super();
		refuseOptions("Notification", o, ["groupId", "groupTitle", "icon", "replyPlaceholder", "sound", "closeButtonText", "toastXml"]);
		if (o.hasReply) unsupported("Notification: hasReply");
		if (o.actions?.length) unsupported("Notification: actions");
		if (o.timeoutType === "never") unsupported("Notification: timeoutType 'never'");
		if (o.urgency && o.urgency !== "normal") unsupported(`Notification: urgency '${o.urgency}'`);
		this.id = o.id ?? crypto.randomUUID();
		this.title = o.title ?? "";
		this.subtitle = o.subtitle ?? "";
		this.body = o.body ?? "";
		this.silent = o.silent ?? false;
		fixedFields(this, "Notification", { hasReply: false, replyPlaceholder: "", timeoutType: "default", urgency: "normal", closeButtonText: "", toastXml: "", groupId: "", groupTitle: "" });
	}
	/** Also those of an earlier run, by their id. */
	static remove(id: string | string[]): void {
		for (const one of Array.isArray(id) ? id : [id]) {
			if (typeof one !== "string") throw new TypeError("id must be a string or an array of strings");
			desktopRequest.closeNotification({ id: one });
			shown.delete(one);
		}
	}
	static isSupported(): boolean { return true; }
	close(): void {
		if (shown.get(this.id) !== this) return;
		desktopRequest.closeNotification({ id: this.id });
		setTimeout(() => { if (shown.get(this.id) === this) closed(this.id); }, 0);
	}
	/** 'show' says that the system took it. The user's settings decide whether it is seen. */
	show(): void {
		let error: unknown;
		try {
			const before = shown.get(this.id);
			showNotification({ id: this.id, title: this.title, subtitle: this.subtitle, body: this.body, silent: this.silent });
			shown.set(this.id, this);
			// The system has one notification for an id, so the one before is gone.
			if (before && before !== this) setTimeout(() => before.emit("close", event()), 0);
		} catch (e) { error = e; }
		setTimeout(() => (error ? this.emit("failed", event(), String((error as Error).message ?? error)) : this.emit("show", event())), 0);
	}
}
complete(Notification, "Notification", ["show", "click", "close", "failed"], true);
