import { nativeImageId } from "../sdks/main/core/NativeImage.ts";
import { Tray as Native } from "../sdks/main/core/Tray.ts";
import { menuConfigWithDefaults } from "../sdks/main/core/menuConfig.ts";
import { desktopRequest } from "../sdks/main/proc/desktopNative.ts";
import { createMenuActionScope } from "../sdks/main/proc/menuActions.ts";
import type { TrayClick } from "../sdks/main/proc/trayControls.ts";
import { complete } from "./base.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { Menu, show } from "./menu.ts";
import { type NativeImage, toImage } from "./nativeImage.ts";
import { refuseOptions, unsupported } from "./unsupported.ts";

const events = { left: "click", right: "right-click", middle: "middle-click", unknown: undefined };
function check(status: string, what: string): void { if (status !== "ok") throw new Error(`${what} failed (${status})`); }
/** The SDK's trays drop roles and keys, so the menu goes to core directly. */
const sendMenu = (id: number, menu: Menu) => menu.give((items) => desktopRequest.setTrayMenu({ id, menuConfig: JSON.stringify(menuConfigWithDefaults(items, createMenuActionScope())), menu: menu.number }));

/**
 * A tray has an item in the menu bar from the end of its constructor until destroy(). `sent` is the menu that core has for the
 * item, which popUpContextMenu may change for a moment, and `hide` stops sending that menu again when it changes.
 */
export type Shown<N = Native, M = Menu> = { at: "new" } | { at: "shown"; native: N; sent: M | null; hide: () => void } | { at: "gone" };
export type ShownEvent<N = Native, M = Menu> = { type: "made"; native: N } | { type: "sent"; menu: M; hide: () => void } | { type: "destroy" };
/** Every legal step. Any other pair changes nothing. */
export function shownAfter<N, M>(shown: Shown<N, M>, event: ShownEvent<N, M>): Shown<N, M> {
	if (shown.at === "gone") return shown;
	switch (event.type) {
		// A new item, for another kind of image, takes the place of the old one and keeps its menu.
		case "made": return shown.at === "new" ? { at: "shown", native: event.native, sent: null, hide: () => {} } : { ...shown, native: event.native };
		case "sent": return shown.at === "shown" ? { ...shown, sent: event.menu, hide: event.hide } : shown;
		case "destroy": return shown.at === "shown" ? { at: "gone" } : shown;
	}
}

/** The item stays until destroy(), as in Electron when the Tray object is kept. */
export class Tray extends EventEmitter {
	#shown: Shown = { at: "new" };
	get #sent(): Menu | null { return this.#shown.at === "shown" ? this.#shown.sent : null; }
	#menu: Menu | null = null;
	#pressed: NativeImage | undefined;
	#title = "";
	#tooltip = "";
	#ignoreDouble = false;

	constructor(image: NativeImage | string, guid?: string) {
		super();
		if (guid !== undefined) unsupported("Tray: a GUID");
		this.#make(toImage(image));
	}
	#alive(): Native { if (this.#shown.at !== "shown") throw new TypeError("Object has been destroyed"); return this.#shown.native; }

	#make(image: NativeImage): void {
		const old = this.#shown.at === "shown" ? this.#shown.native : undefined, native = new Native({ template: image.isTemplateImage(), title: this.#title });
		if (!native.id) throw new Error("The system refused the Tray");
		try {
			draw(native, image);
			if (this.#tooltip) check(native.setTooltip(this.#tooltip), "Tray.setToolTip");
			check(native.setClickHandler((e) => this.#clicked(e)), "Tray");
			// The clicks come here first, and this class opens the menu.
			check(native.setMenuTrigger("manual"), "Tray");
			if (this.#sent) sendMenu(native.id, this.#sent);
			if (this.#pressed) press(native, this.#pressed);
		} catch (error) { native.remove(); throw error; }
		native.on("tray-clicked", (e: any) => { if (e.data?.action) this.#sent?.clicked(e.data.action); });
		this.#shown = shownAfter(this.#shown, { type: "made", native });
		old?.remove();
	}
	#clicked(e: TrayClick): void {
		const name = events[e.button];
		if (!name) return;
		const held = { shiftKey: !!(e.modifiers & 1), ctrlKey: !!(e.modifiers & 2), altKey: !!(e.modifiers & 4), metaKey: !!(e.modifiers & 8) };
		// As in Electron, a left click opens the menu instead of being reported.
		if (name === "click" && this.#menu?.items.length) {
			const status = this.#popup(this.#menu, "tray");
			if (status !== "ok") console.error(`The Tray's menu didn't open (${status})`);
			return;
		}
		this.emit(name, event(held), this.getBounds());
	}
	#send(menu: Menu): void {
		if (menu === this.#sent) return;
		const send = () => sendMenu(this.#alive().id, menu);
		send();
		if (this.#shown.at === "shown") this.#shown.hide();
		this.#shown = shownAfter(this.#shown, { type: "sent", menu, hide: show(menu, send) });
	}

	destroy(): void {
		const was = this.#shown;
		this.#shown = shownAfter(was, { type: "destroy" });
		if (was.at !== "shown") return;
		was.hide();
		was.native.remove();
	}
	isDestroyed(): boolean { return this.#shown.at !== "shown"; }
	setImage(v: NativeImage | string): void {
		const native = this.#alive(), image = toImage(v);
		// Whether macOS colors the image is fixed when the item is made.
		if (image.isTemplateImage() !== native.template) this.#make(image);
		else draw(native, image);
	}
	setPressedImage(v: NativeImage | string): void {
		const image = toImage(v);
		press(this.#alive(), image);
		this.#pressed = image;
	}
	setToolTip(text: string): void {
		check(this.#alive().setTooltip(text), "Tray.setToolTip");
		this.#tooltip = text;
	}
	setTitle(title: string, o: { fontType?: string } = {}): void {
		refuseOptions("Tray.setTitle", o, ["fontType"]);
		this.#alive().setTitle(this.#title = String(title));
	}
	getTitle(): string { this.#alive(); return this.#title; }
	/** Dominion reports every click as 'click', and never sends 'double-click'. */
	setIgnoreDoubleClickEvents(on: boolean): void { this.#alive(); this.#ignoreDouble = !!on; }
	getIgnoreDoubleClickEvents(): boolean { return this.#ignoreDouble; }
	setContextMenu(menu: Menu | null): void {
		this.#alive();
		if (menu !== null && !(menu instanceof Menu)) throw new TypeError("Invalid menu");
		if (menu) this.#send(menu);
		this.#menu = menu;
	}
	popUpContextMenu(menu: Menu | null = this.#menu, position?: { x: number; y: number }): void {
		this.#alive();
		if (menu?.items.length) check(this.#popup(menu, position ?? "tray"), "Tray.popUpContextMenu");
	}
	/** "would_block" is a menu that is open already. */
	#popup(menu: Menu, position: "tray" | { x: number; y: number }): string {
		this.#send(menu);
		const status = this.#alive().popupMenu(position);
		return status === "would_block" ? "ok" : status;
	}
	getBounds(): Electron.Rectangle {
		const { x, y, width, height } = this.#alive().getBounds();
		return { x, y, width, height };
	}
	getGUID(): string | null { return null; }
}
complete(Tray, "Tray", ["click", "right-click", "middle-click"], true);

function press(native: Native, image: NativeImage): void {
	const pixels = image.isEmpty() ? undefined : image.pixels();
	try { desktopRequest.setTrayPressedImage({ id: native.id, image: pixels ? nativeImageId(pixels) : 0 }); } finally { pixels?.release(); }
}
function draw(native: Native, image: NativeImage): void {
	const pixels = image.pixels();
	try { native.setNativeImage(pixels); } finally { pixels.release(); }
}
