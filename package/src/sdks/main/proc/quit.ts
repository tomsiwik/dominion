// From Electrobun's core/Utils.ts (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { call, status } from "./core.ts";
import { relaunchArguments, type LifecycleStatus } from "./lifecycle.ts";

const stopping: Array<() => void> = [];
/** Runs once the app is certain to end: before core stops, or just after it began a relaunch. For open promises and observers. */
export const beforeStop = (run: () => void): void => void stopping.push(run);
function stopFeatures(): void {
	for (const run of stopping.splice(0)) {
		try { run(); } catch (error) { console.error(error); }
	}
}

const quitApprovalBrand = Symbol("ElectrobunQuitApproval");

export interface QuitApproval {
	readonly [quitApprovalBrand]: true;
}

/** How far the program is on its way out. Nothing else remembers it. */
export type Quit =
	| { at: "running" }
	/** The before-quit handlers are being asked. `over` is the round that one of them interrupted by asking itself. */
	| { at: "asking"; approval: QuitApproval; over: QuitApproval | null }
	/** Nobody said no. The approval waits to be used or given back. */
	| { at: "approved"; approval: QuitApproval }
	/** Core was told to stop. */
	| { at: "stopping"; how: "quit" | "relaunch" };
export type QuitEvent =
	| { type: "ask"; approval: QuitApproval }
	| { type: "answer"; approval: QuitApproval; allow: boolean }
	| { type: "cancel"; approval: QuitApproval }
	| { type: "stop"; approval: QuitApproval; how: "quit" | "relaunch" }
	/** Core refused to stop. */
	| { type: "failed" };

/** Every legal step. Any other pair changes nothing. */
export function quitAfter(state: Quit, event: QuitEvent): Quit {
	switch (event.type) {
		case "ask":
			if (state.at === "running") return { at: "asking", approval: event.approval, over: null };
			// A handler that says no and quits itself, like Electron's app, gets its own round. Only one, or two handlers could ask each other forever.
			if (state.at === "asking" && !state.over) return { at: "asking", approval: event.approval, over: state.approval };
			return state;
		case "answer":
			// The round of a handler won, and this one is the round it interrupted: too late.
			if (state.at !== "asking" || state.approval !== event.approval) return state;
			if (event.allow) return { at: "approved", approval: event.approval };
			return state.over ? { at: "asking", approval: state.over, over: null } : { at: "running" };
		case "cancel":
			return state.at === "approved" && state.approval === event.approval ? { at: "running" } : state;
		case "stop":
			return state.at === "approved" && state.approval === event.approval ? { at: "stopping", how: event.how } : state;
		case "failed":
			return state.at === "stopping" ? { at: "running" } : state;
	}
}

let state: Quit = { at: "running" };
const step = (event: QuitEvent): void => { state = quitAfter(state, event); };
const holds = (at: "asking" | "approved", approval: QuitApproval): boolean => state.at === at && state.approval === approval;

/** Ask before-quit handlers once, without starting native shutdown yet. */
export const requestQuitApproval = (): QuitApproval | null => {
	const approval = Object.freeze({
		[quitApprovalBrand]: true as const,
	});
	step({ type: "ask", approval });
	if (!holds("asking", approval)) return null;

	let allow = false;
	try {
		const beforeQuitEvent = electrobunEventEmitter.events.app.beforeQuit({});
		electrobunEventEmitter.emitEvent(beforeQuitEvent);
		allow = !(beforeQuitEvent.responseWasSet && beforeQuitEvent.response?.allow === false);
	} finally {
		step({ type: "answer", approval, allow });
	}
	return holds("approved", approval) ? approval : null;
};

/** Release a reserved approval when arming a post-exit action fails. */
export const cancelQuitApproval = (approval: QuitApproval): void => step({ type: "cancel", approval });

/** Begin shutdown using a previously-approved request without a second veto. */
export const quitAfterApproval = (
	approval: QuitApproval,
	code = 0,
): void => {
	step({ type: "stop", approval, how: "quit" });
	if (state.at !== "stopping") throw new Error("Invalid or expired quit approval");
	try {
		stopFeatures();
		call("quitGracefully", { code, timeoutMs: 5000 });
	} catch (error) {
		step({ type: "failed" });
		throw error;
	}
};

/**
 * Restart with explicit arguments. On success Core starts the replacement
 * and quits internally. A veto or failure leaves the current process running.
 */
export const relaunch = (args: readonly string[] = []): LifecycleStatus => {
	if (!relaunchArguments(args)) return "invalid_argument";
	const approval = requestQuitApproval();
	if (!approval) return "cancelled";
	try {
		const result = status("electrobunRelaunchApproved", { args });
		// Core can queue a stop and return to the native event loop. Consume
		// approval without issuing another quit or replacing its exit code.
		if (result === "ok") {
			step({ type: "stop", approval, how: "relaunch" });
			stopFeatures();
		}
		return result;
	} finally {
		step({ type: "cancel", approval });
	}
};

export const quit = (code = 0): boolean => {
	const approval = requestQuitApproval();
	if (!approval) return false;
	quitAfterApproval(approval, code);
	return true;
};
