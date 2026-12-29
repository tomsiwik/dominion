// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { attempt, type Core, type Failed } from "./answers.ts";
import type { CoreEvent, Status } from "./core.ts";
import { cleanText, utf8 } from "./filePaths.ts";
import type { Point, Rectangle } from "./windowNative.ts";

const buttons = ["unknown", "left", "right", "middle"] as const;
const triggers = ["default", "left", "right", "both", "manual"] as const;

export type TrayStatus = "ok" | Status;
export type TrayMenuTrigger = typeof triggers[number];
export type TrayMenuPosition = "tray" | "cursor" | Point;
export type TrayClick = Readonly<{
	id: number;
	button: typeof buttons[number];
	/** Bit mask: Shift 1, Control 2, Alt/Option 4, Meta/Command 8. */
	modifiers: number;
}>;
export type TrayClickHandler = (event: TrayClick) => void;
export type TrayBoundsResult = { status: "ok"; bounds: Rectangle } | Failed;

export function createTrayControls(core: Core) {
	const handlers = new Map<number, TrayClickHandler>();

	function readBounds(id: number, name: string, args: object): TrayBoundsResult {
		if (!id) return { status: "invalid_handle" };
		const answer = attempt(() => core.call<Rectangle>(name, { id, ...args }));
		if (answer.status !== "ok") return answer;
		const { x, y, width, height } = answer.value;
		if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return { status: "failed" };
		return { status: "ok", bounds: { x, y, width, height } };
	}
	const setClicks = (id: number, enabled: boolean) => core.status("electrobunSetTrayClickHandler", { id, enabled });

	return {
		/** Gives a `tray-activated` event to the handler of its tray. */
		dispatch({ id, button, modifiers }: CoreEvent) {
			const handler = handlers.get(id);
			if (!handler || !Number.isInteger(button) || button < 0 || button >= buttons.length ||
				!Number.isInteger(modifiers) || modifiers < 0 || modifiers > 15) return;
			handler(Object.freeze({ id, button: buttons[button]!, modifiers }));
		},
		setTooltip(id: number, text: string): TrayStatus {
			if (!id) return "invalid_handle";
			if (!cleanText(text) || text.length > 4096 || utf8(text) > 4096) return "invalid_argument";
			return core.status("electrobunSetTrayTooltip", { id, text });
		},
		setClickHandler(id: number, handler: TrayClickHandler | null): TrayStatus {
			if (!id) return "invalid_handle";
			if (handler !== null && typeof handler !== "function") return "invalid_argument";
			const result = setClicks(id, handler !== null);
			if (result === "ok") {
				if (handler) handlers.set(id, handler);
				else handlers.delete(id);
			}
			return result;
		},
		setMenuTrigger(id: number, trigger: TrayMenuTrigger): TrayStatus {
			if (!id) return "invalid_handle";
			const mode = triggers.indexOf(trigger);
			return mode < 0 ? "invalid_argument" : core.status("electrobunSetTrayMenuTrigger", { id, trigger: mode });
		},
		popupMenu(id: number, position: TrayMenuPosition): TrayStatus {
			if (!id) return "invalid_handle";
			if (position === "tray" || position === "cursor") {
				return core.status("electrobunPopupTrayMenu", { id, position: position === "tray" ? 0 : 1 });
			}
			if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return "invalid_argument";
			return core.status("electrobunPopupTrayMenu", { id, position: 2, x: position.x, y: position.y });
		},
		updateMenu(id: number, menuConfig: string): TrayStatus {
			return id ? core.status("electrobunUpdateTrayMenu", { id, menuConfig }) : "invalid_handle";
		},
		getVisibleBounds: (id: number) => readBounds(id, "electrobunGetTrayBounds", {}),
		getPopupBounds(id: number, width: number, height: number, gap: number): TrayBoundsResult {
			if (![width, height, gap].every(Number.isFinite) || width <= 0 || height <= 0 || gap < 0) {
				return { status: "invalid_argument" };
			}
			return readBounds(id, "electrobunGetTrayPopupBounds", { width, height, gap });
		},
		remove(id: number) { handlers.delete(id); },
		stop() {
			for (const id of handlers.keys()) setClicks(id, false);
			handlers.clear();
		},
	};
}
