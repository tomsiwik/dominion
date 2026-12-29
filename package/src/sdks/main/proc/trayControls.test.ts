// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { expect, test } from "../__tests__/expect.ts";
import { fakeCore, type Answer } from "../__tests__/fakeCore.ts";
import { createTrayControls, type TrayClick } from "./trayControls.ts";

function fixture() {
	const state = { status: "ok" as Answer, bounds: { x: -234.5, y: 8, width: 20, height: 20 } as object };
	const { core, calls } = fakeCore((name, args) => {
		if (state.status !== "ok") return state.status;
		if (name === "electrobunGetTrayBounds") return state.bounds;
		if (name === "electrobunGetTrayPopupBounds") return { x: -390, y: 28 + args.gap, width: args.width, height: args.height };
		return null;
	});
	const tray = createTrayControls(core);
	return { tray, calls, state, send: (id: number, button: unknown, modifiers: unknown) => tray.dispatch({ type: "tray-activated", id, button, modifiers }) };
}

test("tray tooltips are bounded UTF-8 and need a tray", () => {
	const { tray, calls } = fixture();
	expect(tray.setTooltip(0, "x")).toBe("invalid_handle");
	for (const text of ["a\0b", "\ud800", "🐱".repeat(1025)]) expect(tray.setTooltip(4, text)).toBe("invalid_argument");
	expect(tray.setTooltip(4, "Ω")).toBe("ok");
	expect(tray.setTooltip(4, "")).toBe("ok");
	expect(calls).toEqual([["electrobunSetTrayTooltip", { id: 4, text: "Ω" }], ["electrobunSetTrayTooltip", { id: 4, text: "" }]]);
});

test("tray popup and menu trigger modes preserve exact global coordinates", () => {
	const { tray, calls } = fixture();
	for (const mode of ["default", "left", "right", "both", "manual"] as const) expect(tray.setMenuTrigger(3, mode)).toBe("ok");
	expect(tray.setMenuTrigger(3, "middle" as "left")).toBe("invalid_argument");
	expect(tray.popupMenu(3, "tray")).toBe("ok");
	expect(tray.popupMenu(3, "cursor")).toBe("ok");
	expect(tray.popupMenu(3, { x: -123.5, y: -90 })).toBe("ok");
	expect(tray.popupMenu(3, { x: NaN, y: 1 })).toBe("invalid_argument");
	expect(calls).toEqual([
		...[0, 1, 2, 3, 4].map(trigger => ["electrobunSetTrayMenuTrigger", { id: 3, trigger }]),
		["electrobunPopupTrayMenu", { id: 3, position: 0 }], ["electrobunPopupTrayMenu", { id: 3, position: 1 }],
		["electrobunPopupTrayMenu", { id: 3, position: 2, x: -123.5, y: -90 }],
	]);
});

test("tray bounds only surface complete visible native geometry", () => {
	const { tray, state } = fixture();
	expect(tray.getVisibleBounds(1)).toEqual({ status: "ok", bounds: { x: -234.5, y: 8, width: 20, height: 20 } });
	expect(tray.getPopupBounds(1, 120, 60, 4)).toEqual({ status: "ok", bounds: { x: -390, y: 32, width: 120, height: 60 } });
	expect(tray.getPopupBounds(1, 0, 60, 4)).toEqual({ status: "invalid_argument" });
	expect(tray.getPopupBounds(1, 120, 60, -1)).toEqual({ status: "invalid_argument" });
	state.bounds = { x: 1, y: 2 };
	expect(tray.getVisibleBounds(1)).toEqual({ status: "failed" });
	state.status = "unavailable";
	expect(tray.getVisibleBounds(1)).toEqual({ status: "unavailable" });
});

test("tray clicks reach only the handler core accepted, and never a removed tray", () => {
	const { tray, calls, state, send } = fixture();
	const seen: TrayClick[] = [];
	expect(tray.setClickHandler(1, event => seen.push(event))).toBe("ok");
	state.status = "would_block";
	expect(tray.setClickHandler(1, null)).toBe("would_block");
	expect(tray.setClickHandler(1, () => { throw Error("rejected handler"); })).toBe("would_block");
	send(1, 2, 9);
	send(1, undefined, 9);
	send(1, 4, 9);
	send(1, 2, 16);
	send(2, 2, 9);
	tray.remove(1);
	send(1, 2, 9);
	state.status = "ok";
	tray.setClickHandler(3, event => seen.push(event));
	tray.stop();
	send(3, 2, 9);
	expect(calls.at(-1)).toEqual(["electrobunSetTrayClickHandler", { id: 3, enabled: false }]);
	expect(seen).toEqual([{ id: 1, button: "right", modifiers: 9 }]);
});
