import { NativeImage, Power, Screen, Secrets, Session, SystemAppearance, Utils } from "dominion/main";
import { ok, same, type Test } from "../main/harness.ts";

export const system: Test[] = [
	{
		area: "Screen", name: "one display is the primary one", needs: "safe",
		run() {
			const displays = Screen.getAllDisplays();
			same(displays.filter((d) => d.isPrimary).length, 1);
			const { bounds, scaleFactor } = Screen.getPrimaryDisplay();
			ok(bounds.width > 0 && bounds.height > 0 && scaleFactor >= 1);
			same(typeof Screen.getCursorScreenPoint().x, "number");
		},
	},
	{ area: "Appearance", name: "can be read", needs: "safe", run() { ok(SystemAppearance.get()); } },
	{ area: "Power", name: "can be read", needs: "safe", run() { ok(Power.getState()); } },
	{
		area: "Power", name: "sleep is held off and allowed again", needs: "fake",
		run() {
			const held = Power.acquireSleepInhibitor("system", "Kitchen test");
			same(held.status, "ok");
			if (held.status === "ok") held.release();
		},
	},
	{
		area: "Images", name: "pixels survive PNG", needs: "mac",
		run() {
			const pixels = new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]);
			const image = NativeImage.fromRGBA(pixels, 2, 1);
			const again = NativeImage.decode(image.copy("png"));
			try {
				same([again.info().width, again.info().height], [2, 1]);
				same([...again.copy("rgba")], [...pixels]);
			} finally {
				again.release();
				image.release();
			}
		},
	},
	{
		area: "Clipboard", name: "text goes in and out", needs: "fake",
		run() {
			Utils.clipboardWriteText("kitchen");
			same(Utils.clipboardReadText(), "kitchen");
			Utils.clipboardClear();
			ok(!Utils.clipboardReadText());
		},
	},
	{
		area: "Secrets", name: "a secret is kept and deleted", needs: "person", steps: "Only works in an installed app. It adds a secret to your keychain and deletes it again.",
		run() {
			same(Secrets.set("kitchen", new Uint8Array([1, 2, 3])), "ok");
			const found = Secrets.get("kitchen");
			same(found.status === "ok" && [...found.value], [1, 2, 3]);
			same(Secrets.delete("kitchen"), "ok");
		},
	},
	{
		area: "Session", name: "cookies stay in their partition", needs: "fake",
		run() {
			const a = Session.fromPartition("kitchen-a");
			const b = Session.fromPartition("kitchen-b");
			same(a.cookies.set({ name: "taste", value: "salt", domain: "example.com", path: "/" }), true);
			same(a.cookies.get({ domain: "example.com" }).map((c) => c.value), ["salt"]);
			same(b.cookies.get({ domain: "example.com" }), []);
			a.cookies.clear();
			same(a.cookies.get({ domain: "example.com" }), []);
		},
	},
	{
		area: "Notifications", name: "appears", needs: "person", steps: "Allow notifications if asked, then click the notification.",
		run: () => new Promise<void>((resolve) => {
			Utils.onNotificationClick(() => resolve());
			Utils.showNotification({ title: "Kitchen", body: "Click me" });
		}),
	},
	{
		area: "Dialogs", name: "a message box answers", needs: "person", steps: "Press the button named Second.",
		async run() { same((await Utils.showMessageBox({ message: "Which one?", buttons: ["First", "Second"] })).response, 1); },
	},
	{
		area: "Dialogs", name: "a file can be chosen", needs: "person", steps: "Choose any file.",
		async run() { same((await Utils.openFileDialog({ canChooseFiles: true, canChooseDirectory: false, allowsMultipleSelection: false })).length, 1); },
	},
];
