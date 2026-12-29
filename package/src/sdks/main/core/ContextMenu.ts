// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { desktopRequest, type ApplicationMenuItemConfig, type ContextMenuPlace } from "../proc/desktopNative.ts";
import { createMenuActionScope } from "../proc/menuActions.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { menuConfigWithDefaults } from "./menuConfig.ts";

// macOS presents asynchronously. Keep only the most recent popup generation,
// including a cancelled popup, until the next show call replaces it.
let currentMenuActions: ReturnType<typeof createMenuActionScope> | undefined;

export const showContextMenu = (menu: Array<ApplicationMenuItemConfig>, place: ContextMenuPlace = {}) => {
	const scope = createMenuActionScope();
	try {
		const menuWithDefaults = menuConfigWithDefaults(menu, scope);
		desktopRequest.showContextMenu({ menuConfig: JSON.stringify(menuWithDefaults), ...place });
		currentMenuActions?.dispose();
		currentMenuActions = scope;
	} catch (error) {
		scope.dispose();
		throw error;
	}
};

export const on = (
	name: "context-menu-clicked",
	handler: (event: unknown) => void,
) => {
	const specificName = `${name}`;
	electrobunEventEmitter.on(specificName, handler);
};
