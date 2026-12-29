import { BrowserWindow } from "dominion/main";

new BrowserWindow({
	title: "Hello World",
	url: "views://main/index.html",
	frame: { x: 200, y: 160, width: 800, height: 600 },
});
