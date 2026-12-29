// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { attempt, type Core } from "./answers.ts";
import { createSystemObserver, type SetHandler } from "./systemObserver.ts";

/** System preferences, independent of application theme overrides.
 * A null field means the platform cannot report that preference. */
export type SystemAppearanceSnapshot = Readonly<{
	colorScheme: "light" | "dark" | null;
	/** Unsigned sRGB 0xRRGGBBAA with straight alpha. */
	accentRGBA: number | null;
	highContrast: boolean | null;
	reducedMotion: boolean | null;
}>;

type Sample = { available: number; flags: number; accent: number };

function snapshot({ available, flags, accent }: Sample): SystemAppearanceSnapshot {
	return Object.freeze({
		colorScheme: available & 1 ? (flags & 1 ? "dark" : "light") : null,
		accentRGBA: available & 2 ? accent >>> 0 : null,
		highContrast: available & 4 ? !!(flags & 4) : null,
		reducedMotion: available & 8 ? !!(flags & 8) : null,
	});
}

export function createSystemAppearance(core: Core, setHandler: SetHandler) {
	let reattached = false;
	let last: SystemAppearanceSnapshot | null = null;

	function get(): SystemAppearanceSnapshot | null {
		if (observer.closed) return null;
		const sample = attempt(() => core.call<Sample>("electrobunGetSystemAppearance"));
		return sample.status === "ok" ? snapshot(sample.value) : null;
	}

	// Core can still have events from before a detach. After a reattach,
	// deliver only distinct current values.
	const observer = createSystemObserver(setHandler, ({ available, flags, accent }): SystemAppearanceSnapshot | null => {
		if (!reattached) return snapshot({ available, flags, accent });
		const next = get();
		if (!next || (last && next.colorScheme === last.colorScheme &&
			next.accentRGBA === last.accentRGBA && next.highContrast === last.highContrast &&
			next.reducedMotion === last.reducedMotion)) return null;
		last = next;
		return next;
	}, () => {
		reattached = true;
		last = get();
	});

	return { get, onChange: observer.subscribe, stop: observer.stop };
}
