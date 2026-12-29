import { Screen as Native, type Display as NativeDisplay } from "../sdks/main/proc/windowNative.ts";
import { complete } from "./base.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { host } from "./host.ts";
import { unknownFields } from "./unsupported.ts";

type Point = { x: number; y: number };
type Rect = Point & { width: number; height: number };
const unknown = ["label", "rotation", "internal", "displayFrequency", "colorDepth", "depthPerComponent", "colorSpace", "monochrome", "maximumCursorSize"];

function display({ id, bounds, workArea, scaleFactor }: NativeDisplay): Electron.Display {
	return unknownFields({
		id, bounds, workArea, scaleFactor, size: { width: bounds.width, height: bounds.height }, workAreaSize: { width: workArea.width, height: workArea.height },
		detected: true, nativeOrigin: { x: bounds.x, y: bounds.y }, touchSupport: "unknown", accelerometerSupport: "unknown",
	}, "Display", unknown) as Electron.Display;
}

class Screen extends EventEmitter {
	/** Undefined until somebody listens: then the system is watched, and these are the displays that were last told. */
	#known: Electron.Display[] | undefined;
	constructor() {
		super();
		// Every way to listen comes by here: on, once and prependListener.
		super.on("newListener", () => this.#watch());
	}
	#watch(): void {
		if (this.#known) return;
		this.#known = Native.getAllDisplays().map(display);
		Native.onDisplaysChanged((now) => this.#changed(now.map(display)));
	}
	#ready(): void { if (!host.isReady()) throw new Error("The 'screen' module can't be used before the app 'ready' event"); }
	/** Compares with the displays known before and reports what differs. */
	#changed(now: Electron.Display[]): void {
		const before = new Map((this.#known ?? []).map((d) => [d.id, d]));
		this.#known = now;
		for (const d of now) {
			const old = before.get(d.id);
			before.delete(d.id);
			if (!old) { this.emit("display-added", event(), d); continue; }
			const what = (["bounds", "workArea", "scaleFactor"] as const).filter((k) => JSON.stringify(d[k]) !== JSON.stringify(old[k]));
			if (what.length) this.emit("display-metrics-changed", event(), d, what);
		}
		for (const d of before.values()) this.emit("display-removed", event(), d);
	}
	getAllDisplays(): Electron.Display[] { this.#ready(); return Native.getAllDisplays().map(display); }
	getPrimaryDisplay(): Electron.Display { this.#ready(); return display(Native.getPrimaryDisplay()); }
	getCursorScreenPoint(): Point { this.#ready(); return Native.getCursorScreenPoint(); }
	// macOS counts in points everywhere, so nothing changes.
	dipToScreenPoint({ x, y }: Point): Point { return { x, y }; }
	screenToDipPoint({ x, y }: Point): Point { return { x, y }; }
	dipToScreenRect(_window: unknown, { x, y, width, height }: Rect): Rect { return { x, y, width, height }; }
	screenToDipRect(_window: unknown, { x, y, width, height }: Rect): Rect { return { x, y, width, height }; }
	getDisplayNearestPoint({ x, y }: Point): Electron.Display { return this.getDisplayMatching({ x, y, width: 1, height: 1 }); }
	getDisplayMatching(r: Rect): Electron.Display { this.#ready(); return display(Native.bestDisplay(r) ?? Native.getPrimaryDisplay()); }
}
export const screen = complete(new Screen(), "Screen", ["display-added", "display-removed", "display-metrics-changed"]);
