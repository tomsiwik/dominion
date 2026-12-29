import { screenCapture } from "../sdks/main/core/Utils.ts";
import { desktopRequest, SystemAppearance } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";
import EventEmitter from "./events.ts";
import { unknownFields, unsupported } from "./unsupported.ts";

class SystemPreferences extends EventEmitter {
	/** RRGGBBAA */
	getAccentColor(): string {
		const color = SystemAppearance.get()?.accentRGBA;
		return typeof color === "number" ? color.toString(16).padStart(8, "0") : unsupported("systemPreferences.getAccentColor", "the system doesn't tell its accent color");
	}
	getEffectiveAppearance(): "dark" | "light" | "unknown" { return SystemAppearance.get()?.colorScheme ?? "unknown"; }
	get effectiveAppearance(): "dark" | "light" | "unknown" { return this.getEffectiveAppearance(); }
	getAnimationSettings(): Electron.AnimationSettings {
		const prefersReducedMotion = SystemAppearance.get()?.reducedMotion ?? false;
		return unknownFields({ prefersReducedMotion }, "systemPreferences.getAnimationSettings()", ["shouldRenderRichAnimation", "scrollAnimationsEnabledBySystem", "prefersAnimatedImagesStartPaused"]) as Electron.AnimationSettings;
	}
	get accessibilityDisplayShouldReduceTransparency(): boolean { return desktopRequest.accessibilityDisplay().reducedTransparency; }
	getMediaAccessStatus(type: string): "granted" | "denied" {
		if (type !== "screen") unsupported(`systemPreferences.getMediaAccessStatus('${type}')`);
		return screenCapture.hasAccess() ? "granted" : "denied";
	}
}
export const systemPreferences = complete(new SystemPreferences(), "SystemPreferences", []);
