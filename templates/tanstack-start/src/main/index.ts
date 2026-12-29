import { app, BrowserWindow, nativeTheme } from "electron";

await app.whenReady();
// The page draws up to the window's top edge, in the same grey, and its header moves the window: see src/styles.css.
const window = new BrowserWindow({ title: "TanStack Start", width: 900, height: 700, titleBarStyle: "hiddenInset", backgroundColor: nativeTheme.shouldUseDarkColors ? "#28282a" : "#ececec" });
// TanStack Start's server renders the page and runs the server functions. dominion.config.ts names it.
window.loadURL("app://main/");
