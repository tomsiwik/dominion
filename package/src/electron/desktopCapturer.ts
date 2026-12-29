import { Screen } from "../sdks/main/proc/windowNative.ts";
import { complete } from "./base.ts";
import { NativeImage } from "./nativeImage.ts";
import { unsupported } from "./unsupported.ts";

export const desktopCapturer = complete({
	/** Whole screens, one pixel for each point. */
	async getSources({ types, thumbnailSize = { width: 150, height: 150 } }: Electron.SourcesOptions): Promise<Electron.DesktopCapturerSource[]> {
		if (!Array.isArray(types)) throw new TypeError("Invalid options: types must be an array");
		if (types.includes("window")) unsupported("desktopCapturer.getSources: the type 'window'");
		if (!types.includes("screen")) return [];
		return Screen.getAllDisplays().map(({ id, bounds }, i, all) => {
			let thumbnail = NativeImage.createEmpty();
			if (thumbnailSize.width > 0 && thumbnailSize.height > 0) {
				const rgba = Screen.captureRegion(bounds);
				if (!rgba) throw new Error("desktopCapturer.getSources failed: the screen can't be captured, or the user hasn't allowed it");
				const by = Math.min(thumbnailSize.width / bounds.width, thumbnailSize.height / bounds.height);
				thumbnail = NativeImage.fromRGBA(rgba, bounds.width, bounds.height).resize({ width: Math.max(1, Math.round(bounds.width * by)), height: Math.max(1, Math.round(bounds.height * by)) });
			}
			return { id: `screen:${id}:0`, name: all.length === 1 ? "Entire screen" : `Screen ${i + 1}`, display_id: String(id), thumbnail: thumbnail as any, appIcon: null as any };
		});
	},
}, "DesktopCapturer", []);
