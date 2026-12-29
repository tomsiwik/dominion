// What the desktop calls make of the user's and the system's answers, which "fake.set" chooses.
import { call as raw } from "dominion:core";
import { expect, test } from "./expect.ts";
import * as Utils from "../core/Utils.ts";
import { NativeImage } from "../core/NativeImage.ts";
import { Secrets, desktopRequest } from "../proc/desktopNative.ts";

const answers = (chosen: object) => raw("fake.set", chosen);

test("a file dialog gives the chosen files", async () => {
	answers({ files: ["/a b", "/ü"] });
	expect(await Utils.openFileDialog()).toEqual(["/a b", "/ü"]);
	answers({ files: [] });
	expect(await Utils.openFileDialog()).toEqual([]);
});

test("a message box gives the button and the checkbox", async () => {
	answers({ button: 1, checked: true });
	expect(await Utils.showMessageBox({ title: "T", buttons: ["Yes", "No"] })).toEqual({ response: 1 });
	answers({ button: 0, checked: false });
});

test("a decoded picture becomes an image", () => {
	answers({ image: { width: 2, height: 1, rgba: [1, 2, 3, 4, 5, 6, 7, 8] } });
	const image = NativeImage.decode(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGNgZGJmYWVj5wAAAIEAJZh10J8AAAAASUVORK5CYII="), (c) => c.charCodeAt(0)));
	expect([...image.copy("rgba")]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
	image.release();
});

test("an installed app keeps secrets, and add doesn't replace one", () => {
	answers({ app: ["org.example", "dev"] });
	expect(Secrets.get("k")).toEqual({ status: "not_found" });
	expect(Secrets.add("k", Uint8Array.of(1))).toBe("ok");
	expect(Secrets.add("k", Uint8Array.of(2))).toBe("exists");
	const kept = Secrets.get("k");
	expect(kept.status === "ok" && [...kept.value]).toEqual([1]);
	expect(Secrets.delete("k")).toBe("ok");
});

test("idle time and screen recording are what the system says", () => {
	answers({ idle: 61.5, mayRecord: true });
	expect(desktopRequest.systemIdleTime()).toBe(61);
	expect(Utils.screenCapture.hasAccess()).toBe(true);
	answers({ idle: 0, mayRecord: false });
});

test("locale, network and reduced transparency are what the system says", () => {
	answers({ locale: { languages: ["nl-NL", "en-GB"], locale: "nl_NL", country: "NL" }, online: false, reducedTransparency: true });
	expect(desktopRequest.systemLocale()).toEqual({ languages: ["nl-NL", "en-GB"], locale: "nl_NL", country: "NL" });
	expect(desktopRequest.networkOnline()).toBe(false);
	expect(desktopRequest.accessibilityDisplay().reducedTransparency).toBe(true);
	answers({ locale: { languages: ["en-US"], locale: "en_US", country: "US" }, online: true, reducedTransparency: false });
	expect(desktopRequest.networkOnline()).toBe(true);
});
