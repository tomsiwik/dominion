// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { desktopRequest, type ApplicationMenuItemConfig } from "../proc/desktopNative.ts";
import { createMenuActionScope } from "../proc/menuActions.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import type ElectrobunEvent from "../events/event.ts";
import { menuConfigWithDefaults } from "./menuConfig.ts";

export type DockMenuClickedEvent = ElectrobunEvent<
	{ action: string; data?: unknown },
	void
>;

let currentMenuActions: ReturnType<typeof createMenuActionScope> | undefined;

/** Whether this process can access the native macOS Dock integration. */
export const isSupported = (): boolean => true;

/** Replace the custom Dock menu. Pass null or [] to remove it. */
export const setMenu = (menu: Array<ApplicationMenuItemConfig> | null): boolean => {
	const scope = createMenuActionScope();
	try {
		const menuConfig = JSON.stringify(menuConfigWithDefaults(menu ?? [], scope));
		if (!desktopRequest.setDockMenu({ menuConfig })) {
			scope.dispose();
			return false;
		}
		currentMenuActions?.dispose();
		currentMenuActions = scope;
		return true;
	} catch (error) {
		scope.dispose();
		throw error;
	}
};

/**
 * Set the Dock badge text. An empty string removes the badge.
 * Badge visibility depends on macOS notification permission and app icon badge
 * settings. This method does not request permission; true means the native API
 * accepted the label, not that macOS displayed it.
 */
export const setBadge = (label: string): boolean => {
	return desktopRequest.setDockBadge({ label });
};

/** Show progress from 0 to 1, or pass null to restore the original Dock tile. */
export const setProgress = (progress: number | null): boolean => {
	if (progress !== null &&
		(!Number.isFinite(progress) || progress < 0 || progress > 1)) {
		throw new RangeError("Dock progress must be a finite number between 0 and 1, or null");
	}
	return desktopRequest.setDockProgress({ progress: progress ?? -1 });
};

/** Listen for custom Dock menu actions. Returns a function that removes the listener. */
export const on = (
	name: "dock-menu-clicked",
	handler: (event: DockMenuClickedEvent) => void,
): (() => void) => {
	electrobunEventEmitter.on(name, handler);
	return () => electrobunEventEmitter.off(name, handler);
};
