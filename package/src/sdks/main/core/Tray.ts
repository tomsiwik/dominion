// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import type { TrayBoundsResult, TrayClickHandler, TrayMenuPosition, TrayMenuTrigger, TrayStatus } from "../proc/trayControls.ts";
import { desktopRequest, trayControls, type MenuItemConfig } from "../proc/desktopNative.ts";
import { createMenuActionScope } from "../proc/menuActions.ts";
import type { Rectangle } from "../proc/windowNative.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { VIEWS_FOLDER } from "./Paths.ts";
import { join } from "cottontail:path";
import { setTrayNativeImage, type NativeImage } from "./NativeImage.ts";

type NonDividerMenuItem = Exclude<
	MenuItemConfig,
	{ type: "divider" | "separator" }
>;

const TrayMap: { [id: number]: Tray } = {};

export type TrayOptions = {
	title?: string;
	image?: string;
	template?: boolean;
	width?: number;
	height?: number;
};

/** Where a tray is. `id` is core's, and there is one only while core has the tray. */
export type TrayLife =
	/** Core has no tray for it: not made yet, or core refused. Showing it tries again. */
	| { at: "none" }
	| { at: "shown"; id: number }
	| { at: "hidden"; id: number }
	/** Removed for good. Nothing brings it back. */
	| { at: "removed" };
export type TrayEvent =
	| { on: "created"; id: number }
	/** A tray that core made was given back, because the rest of its making failed. */
	| { on: "released" }
	| { on: "shown" }
	| { on: "hidden" }
	| { on: "removed" };

/** Every legal step. Any other pair returns the same value. */
export function trayStep(was: TrayLife, event: TrayEvent): TrayLife {
	switch (was.at) {
		case "none":
			if (event.on === "created") return { at: "shown", id: event.id };
			if (event.on === "removed") return { at: "removed" };
			return was;
		case "shown":
		case "hidden":
			if (event.on === "released") return { at: "none" };
			if (event.on === "removed") return { at: "removed" };
			if (event.on === "hidden" && was.at === "shown") return { at: "hidden", id: was.id };
			if (event.on === "shown" && was.at === "hidden") return { at: "shown", id: was.id };
			return was;
		case "removed":
			return was;
	}
}

export class Tray {
	private life: TrayLife = { at: "none" };
	title = "";
	image = "";
	template = true;
	width = 16;
	height = 16;
	menu: Array<MenuItemConfig> | null = null;
	private readonly clickHandlers: Array<(event: unknown) => void> = [];
	private menuActions: ReturnType<typeof createMenuActionScope> | undefined;

	constructor({
		title = "",
		image = "",
		template = true,
		width = 16,
		height = 16,
	}: TrayOptions = {}) {
		this.title = title;
		this.image = image;
		this.template = template;
		this.width = width;
		this.height = height;

		if (this.createNativeTray()) {
			TrayMap[this.id] = this;
		}
	}

	/** Core's id of the tray, 0 while core has none. */
	get id(): number {
		return this.life.at === "shown" || this.life.at === "hidden" ? this.life.id : 0;
	}

	get visible(): boolean {
		return this.life.at === "shown";
	}

	private createNativeTray(): boolean {
		try {
			const trayId = desktopRequest.createTray({
				title: this.title,
				image: this.resolveImagePath(this.image),
				template: this.template,
				width: this.width,
				height: this.height,
			});

			if (!trayId) {
				throw new Error("Tray creation returned an invalid id");
			}

			this.life = trayStep(this.life, { on: "created", id: trayId });
			// A failed first creation leaves no native ID to own the menu or
			// receive clicks. Restore only on creation, never on ordinary show.
			if (this.menu) this.replaceMenu(this.menu, false);
			for (const handler of this.clickHandlers) {
				electrobunEventEmitter.on(`tray-clicked-${trayId}`, handler);
			}
			return true;
		} catch (error) {
			if (this.id) this.releaseNativeTray({ on: "released" });
			console.warn("Tray creation failed:", error);
			console.warn(
				"System tray functionality may not be available on this platform",
			);
			return false;
		}
	}

	resolveImagePath(imgPath: string) {
		if (imgPath.startsWith("views://")) {
			return join(VIEWS_FOLDER, imgPath.replace("views://", ""));
		} else {
			// can specify any file path here
			return imgPath;
		}
	}

	setTitle(title: string) {
		this.title = title;
		if (!this.id) return;
		desktopRequest.setTrayTitle({ id: this.id, title });
	}

	/** Core retains a successful replacement. The caller can release the image. */
	setNativeImage(image: NativeImage) {
		setTrayNativeImage(this.id, image);
		this.image = "";
	}

	setImage(imgPath: string) {
		if (this.id) {
			desktopRequest.setTrayImage({
				id: this.id,
				image: this.resolveImagePath(imgPath),
			});
		}
		this.image = imgPath;
	}

	setMenu(menu: Array<MenuItemConfig>) {
		if (!this.id) {
			this.menu = menu;
			return;
		}
		this.replaceMenu(menu, false);
	}

	/** Update a live menu. Rejection preserves the previous menu and its action data. */
	updateMenu(menu: Array<MenuItemConfig>): TrayStatus {
		if (!this.id) return "invalid_handle";
		if (!Array.isArray(menu)) return "invalid_argument";
		return this.replaceMenu(menu, true);
	}

	private replaceMenu(menu: Array<MenuItemConfig>, live: boolean): TrayStatus {
		const scope = createMenuActionScope();
		try {
			const menuWithDefaults = menuConfigWithDefaults(menu, scope);
			const menuConfig = JSON.stringify(menuWithDefaults);
			if (live) {
				const result = trayControls.updateMenu(this.id, menuConfig);
				if (result !== "ok") return result;
			} else {
				desktopRequest.setTrayMenu({ id: this.id, menuConfig });
			}
			this.menu = menu;
			this.menuActions?.dispose();
			this.menuActions = scope;
			return "ok";
		} catch (error) {
			if (live) return "invalid_argument";
			throw error;
		} finally {
			if (this.menuActions !== scope) scope.dispose();
		}
	}

	setTooltip(text: string): TrayStatus {
		return trayControls.setTooltip(this.id, text);
	}

	/** Configure detailed activation events independently of legacy tray-clicked actions. */
	setClickHandler(handler: TrayClickHandler | null): TrayStatus {
		return trayControls.setClickHandler(this.id, handler);
	}

	setMenuTrigger(trigger: TrayMenuTrigger): TrayStatus {
		return trayControls.setMenuTrigger(this.id, trigger);
	}

	popupMenu(position: TrayMenuPosition = "tray"): TrayStatus {
		return trayControls.popupMenu(this.id, position);
	}

	/** Fresh top-left logical screen bounds; unavailable for hidden trays. */
	getVisibleBounds(): TrayBoundsResult {
		return trayControls.getVisibleBounds(this.id);
	}

	/** Anchored popup placement clamped to the display's work area. */
	getPopupBounds(width: number, height: number, gap = 0): TrayBoundsResult {
		return trayControls.getPopupBounds(this.id, width, height, gap);
	}

	on(name: "tray-clicked", handler: (event: unknown) => void) {
		if (this.id) electrobunEventEmitter.on(`${name}-${this.id}`, handler);
		this.clickHandlers.push(handler);
	}

	setVisible(visible: boolean) {
		if (visible === this.visible) {
			return;
		}

		if (!visible) {
			if (this.id) desktopRequest.hideTray({ id: this.id });
			this.life = trayStep(this.life, { on: "hidden" });
			return;
		}

		// A removed tray is not made again.
		if (this.life.at === "removed") return;

		if (!this.id) {
			if (this.createNativeTray()) {
				TrayMap[this.id] = this;
			}
			return;
		}

		if (desktopRequest.showTray({ id: this.id })) this.life = trayStep(this.life, { on: "shown" });
	}

	getBounds(): Rectangle {
		return desktopRequest.getTrayBounds({ id: this.id });
	}

	private releaseNativeTray(event: { on: "released" } | { on: "removed" }) {
		const trayId = this.id;
		if (trayId) {
			desktopRequest.removeTray({ id: trayId });
			for (const handler of this.clickHandlers) {
				electrobunEventEmitter.off(`tray-clicked-${trayId}`, handler);
			}
		}
		delete TrayMap[trayId];
		this.menuActions?.dispose();
		this.menuActions = undefined;
		this.life = trayStep(this.life, event);
	}

	remove() {
		this.releaseNativeTray({ on: "removed" });
		this.menu = null;
		this.clickHandlers.length = 0;
	}

	static getById(id: number) {
		return TrayMap[id];
	}

	static getAll() {
		return Object.values(TrayMap);
	}

	static removeById(id: number) {
		const tray = TrayMap[id];
		if (tray) {
			tray.remove();
		}
	}
}

const menuConfigWithDefaults = (
	menu: Array<MenuItemConfig>,
	scope: ReturnType<typeof createMenuActionScope>,
): Array<MenuItemConfig> => {
	return menu.map((item) => {
		if (item.type === "divider" || item.type === "separator") {
			return { type: "divider" } as const;
		} else {
			const menuItem = item as NonDividerMenuItem;
			// Use shared serialization method
			const actionWithDataId = menuItem.submenu
				? "" : scope.serialize(
				menuItem.action || "",
				menuItem.data,
			);

			return {
				label: menuItem.label || "",
				type: menuItem.type || "normal",
				...(menuItem.submenu ? {} : { action: actionWithDataId }),
				// default enabled to true unless explicitly set to false
				enabled: menuItem.enabled === false ? false : true,
				checked: Boolean(menuItem.checked),
				hidden: Boolean(menuItem.hidden),
				...(menuItem.tooltip ? { tooltip: menuItem.tooltip } : {}),
				...(menuItem.submenu
					? { submenu: menuConfigWithDefaults(menuItem.submenu, scope) }
					: {}),
			};
		}
	});
};
