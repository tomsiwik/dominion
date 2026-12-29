import { desktopRequest, SystemAppearance } from "../sdks/main/proc/desktopNative.ts";
import { complete } from "./base.ts";
import EventEmitter from "./events.ts";

const look = () => {
	const { colorScheme, highContrast } = SystemAppearance.get() ?? {};
	return { dark: colorScheme === "dark", contrast: highContrast ?? false, ...desktopRequest.accessibilityDisplay() };
};

class NativeTheme extends EventEmitter {
	#last: string | undefined;
	#source: "system" | "light" | "dark" = "system";
	constructor() {
		super();
		// Every way to listen comes by here: on, once and prependListener.
		super.on("newListener", () => this.#watch());
	}
	/** `#last` is undefined until somebody listens: then the system is watched, and it is the look that was last told. */
	#watch(): void {
		if (this.#last !== undefined) return;
		this.#last = JSON.stringify(look());
		SystemAppearance.onChange(() => {
			const now = JSON.stringify(look());
			if (now !== this.#last) { this.#last = now; this.emit("updated"); }
		});
	}
	get themeSource(): "system" | "light" | "dark" { return this.#source; }
	set themeSource(v: "system" | "light" | "dark") {
		if (!["system", "light", "dark"].includes(v)) throw new TypeError(`Invalid themeSource: ${v}`);
		if (v === this.#source) return;
		desktopRequest.setAppAppearance({ source: v });
		this.#source = v;
		setTimeout(() => this.emit("updated"), 0);
	}
	get shouldUseDarkColors(): boolean { return this.#source === "system" ? look().dark : this.#source === "dark"; }
	get shouldUseDarkColorsForSystemIntegratedUI(): boolean { return look().dark; }
	get shouldUseHighContrastColors(): boolean { return look().contrast; }
	get prefersReducedTransparency(): boolean { return look().reducedTransparency; }
	get shouldDifferentiateWithoutColor(): boolean { return look().differentiateWithoutColor; }
	get shouldUseInvertedColorScheme(): boolean { return look().invertedColors; }
	/** Only Windows has it. */
	get inForcedColorsMode(): boolean { return false; }
}
export const nativeTheme = complete(new NativeTheme(), "NativeTheme", ["updated"]);
