// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { desktopRequest, type ApplicationMenuItemConfig } from "../proc/desktopNative.ts";
import { createMenuActionScope } from "../proc/menuActions.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { menuConfigWithDefaults } from "./menuConfig.ts";

let currentMenuActions: ReturnType<typeof createMenuActionScope> | undefined;

export const setApplicationMenu = (menu: Array<ApplicationMenuItemConfig>) => {
	const scope = createMenuActionScope();
	try {
		const menuWithDefaults = menuConfigWithDefaults(menu, scope);
		desktopRequest.setApplicationMenu({ menuConfig: JSON.stringify(menuWithDefaults) });
		currentMenuActions?.dispose();
		currentMenuActions = scope;
	} catch (error) {
		scope.dispose();
		throw error;
	}
};

export const on = (
	name: "application-menu-clicked",
	handler: (event: unknown) => void,
) => {
	const specificName = `${name}`;
	electrobunEventEmitter.on(specificName, handler);
};
