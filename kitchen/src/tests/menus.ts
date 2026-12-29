import { ApplicationMenu, ContextMenu, Dock, GlobalShortcut, Tray } from "dominion/main";
import { ok, same, type Test } from "../main/harness.ts";

/** Resolves with the action of the next click that `on` reports. */
const nextAction = (on: (name: any, handler: (event: unknown) => void) => unknown, name: string) =>
	new Promise<string>((resolve) => { on(name, (event) => resolve((event as { data: { action: string } }).data.action)); });

export const menus: Test[] = [
	{
		area: "Dock", name: "menu, badge and progress", needs: "fake",
		run() {
			try {
				same(Dock.setMenu([{ label: "More", submenu: [{ label: "One", action: "one" }] }, { type: "separator" }]), true);
				same(Dock.setBadge("2"), true);
				for (const value of [0, 0.5, 1]) same(Dock.setProgress(value), true);
			} finally {
				same(Dock.setMenu(null), true);
				same(Dock.setBadge(""), true);
				same(Dock.setProgress(null), true);
			}
		},
	},
	{
		area: "Tray", name: "an icon can be made, changed and removed", needs: "fake",
		run() {
			const tray = new Tray({ title: "Kitchen" });
			try {
				same(Tray.getById(tray.id)?.id, tray.id);
				tray.setTitle("Changed");
				same(tray.updateMenu([{ type: "normal", label: "One", action: "one" }]), "ok");
				same(tray.setTooltip("Tests"), "ok");
			} finally {
				tray.remove();
			}
			same(Tray.getAll().some((t) => t.id === tray.id), false);
		},
	},
	{
		area: "Global shortcut", name: "is registered and removed", needs: "fake",
		run() {
			const key = "CommandOrControl+Shift+F12";
			same(GlobalShortcut.register(key, () => {}), true);
			same(GlobalShortcut.isRegistered(key), true);
			GlobalShortcut.unregister(key);
			same(GlobalShortcut.isRegistered(key), false);
		},
	},
	{
		area: "Application menu", name: "a click reaches the app", needs: "person", steps: "Choose Kitchen Test > Click me in the menu bar.",
		async run() {
			ApplicationMenu.setApplicationMenu([
				{ label: "Kitchen", submenu: [{ role: "quit" }] },
				{ label: "Kitchen Test", submenu: [{ label: "Click me", action: "clicked", accelerator: "k" }] },
			]);
			same(await nextAction(ApplicationMenu.on, "application-menu-clicked"), "clicked");
		},
	},
	{
		area: "Context menu", name: "a click reaches the app", needs: "person", steps: "Choose Click me in the menu that opens.",
		async run() {
			const action = nextAction(ContextMenu.on, "context-menu-clicked");
			ContextMenu.showContextMenu([{ label: "Click me", action: "clicked" }]);
			same(await action, "clicked");
		},
	},
	{
		area: "Global shortcut", name: "works from another app", needs: "person", steps: "Go to another app and press Command+Shift+F12.",
		async run() {
			const key = "CommandOrControl+Shift+F12";
			try {
				await new Promise<void>((resolve) => ok(GlobalShortcut.register(key, resolve)));
			} finally {
				GlobalShortcut.unregister(key);
			}
		},
	},
];
