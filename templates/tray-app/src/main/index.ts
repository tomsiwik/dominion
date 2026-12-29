import { BrowserWindow, Tray, Utils } from "dominion/main";

const tray = new Tray({ title: "Tray App" });
tray.setMenu([
	{ type: "normal", label: "Open window", action: "open" },
	{ type: "divider" },
	{ type: "normal", label: "Quit", action: "quit" },
]);

let window: BrowserWindow | undefined;

tray.on("tray-clicked", (event) => {
	const { action } = (event as { data: { action: string } }).data;
	if (action === "quit") {
		tray.remove();
		Utils.quit();
	}
	if (action !== "open" || window) return;
	window = new BrowserWindow({ title: "Tray App", url: "views://main/index.html", frame: { x: 200, y: 160, width: 480, height: 320 } });
	window.on("close", () => { window = undefined; });
});
