import { BrowserWindow } from "dominion/main";

new BrowserWindow({
	title: "Vanilla Vite",
	url: "views://main/index.html",
	frame: { x: 200, y: 160, width: 900, height: 700 },
});
