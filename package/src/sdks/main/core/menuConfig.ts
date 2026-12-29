// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import type { ApplicationMenuItemConfig, MenuItemExtras } from "../proc/desktopNative.ts";
import type { createMenuActionScope } from "../proc/menuActions.ts";
import { roleLabelMap } from "./menuRoles.ts";

type NonDividerMenuItem = {
	type?: "normal";
	label?: string;
	tooltip?: string;
	action?: string;
	role?: string;
	data?: unknown;
	submenu?: Array<ApplicationMenuItemConfig>;
	enabled?: boolean;
	checked?: boolean;
	hidden?: boolean;
	accelerator?: string;
} & MenuItemExtras;

export const menuConfigWithDefaults = (
	menu: Array<ApplicationMenuItemConfig>,
	scope: ReturnType<typeof createMenuActionScope>,
): Array<ApplicationMenuItemConfig> => {
	return menu.map((item) => {
		if (item.type === "divider" || item.type === "separator") {
			return { type: "divider" } as const;
		} else {
			const menuItem = item as NonDividerMenuItem;
			// Use shared serialization method
			const actionWithDataId = menuItem.submenu || menuItem.role
				? "" : scope.serialize(
				menuItem.action || "",
				menuItem.data,
			);

			return {
				label:
					menuItem.label ||
					roleLabelMap[menuItem.role as keyof typeof roleLabelMap] ||
					"",
				type: menuItem.type || "normal",
				// application menus can either have an action or a role. not both.
				...(menuItem.submenu ? {} : menuItem.role
					? { role: menuItem.role }
					: { action: actionWithDataId }),
				// default enabled to true unless explicitly set to false
				enabled: menuItem.enabled === false ? false : true,
				checked: Boolean(menuItem.checked),
				hidden: Boolean(menuItem.hidden),
				...(menuItem.tooltip ? { tooltip: menuItem.tooltip } : {}),
				...(menuItem.accelerator ? { accelerator: menuItem.accelerator } : {}),
				...(menuItem.sublabel ? { sublabel: menuItem.sublabel } : {}),
				...(menuItem.icon ? { icon: menuItem.icon } : {}),
				...(menuItem.iconImage ? { iconImage: menuItem.iconImage, iconTemplate: Boolean(menuItem.iconTemplate) } : {}),
				...(menuItem.menu ? { menu: menuItem.menu } : {}),
				...(menuItem.submenu
					? { submenu: menuConfigWithDefaults(menuItem.submenu, scope) }
					: {}),
			};
		}
	});
};
