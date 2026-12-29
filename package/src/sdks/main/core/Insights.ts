// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { bundle, identityFolder } from "../proc/bundle.ts";
import { insightsNative } from "../proc/insights.ts";
import { validInsightsEventName, validInsightsProperties, type InsightsConfig, type InsightsProperties } from "./InsightsConfig.ts";

export type { InsightsConfig, InsightsProperties } from "./InsightsConfig.ts";

const DELIVERY_MS = 60_000;

type Clock = ReturnType<typeof setInterval>;
/** `delivery` is the clock that asks core to deliver. It starts when core first accepts the settings, and never twice. */
export type InsightsState =
	/** Nobody asked yet: the first use reads dominion.config. */
	| { at: "untried" }
	| { at: "off"; delivery: Clock | null }
	| { at: "on"; delivery: Clock };
export type InsightsEvent =
	/** There are no settings, or nowhere to keep the events. */
	| { on: "unable" }
	/** Core did not take the settings. */
	| { on: "refused" }
	/** `delivery` is used only when no clock runs yet. */
	| { on: "accepted"; delivery: Clock };

/** Every legal step. Any other pair returns the same value. */
export function insightsStep(was: InsightsState, event: InsightsEvent): InsightsState {
	if (event.on === "accepted") {
		if (was.at === "on") return was;
		return { at: "on", delivery: (was.at === "off" ? was.delivery : null) ?? event.delivery };
	}
	if (was.at === "untried") return { at: "off", delivery: null };
	if (was.at === "on" && event.on === "refused") return { at: "off", delivery: was.delivery };
	return was;
}

/** Everything but the native calls and the bundle, which a test replaces. */
export function createInsights(native: typeof insightsNative, app: typeof bundle, folder: typeof identityFolder) {
	let state: InsightsState = { at: "untried" };

	/** Uses the settings from dominion.config, if there are any. */
	function initialize(): boolean {
		if (state.at !== "untried") return state.at === "on";
		const insights = app()?.version.insights;
		if (insights) return configure(insights);
		state = insightsStep(state, { on: "unable" });
		return false;
	}

	function configure(config: InsightsConfig): boolean {
		const storagePath = folder();
		const own = app();
		if (!storagePath || !own) {
			state = insightsStep(state, { on: "unable" });
			return false;
		}
		const { version, hash, channel } = own.version;
		if (!native.configure({ appId: config.appId, apiUrl: config.apiUrl, enabled: config.enabled === true, storagePath, version, buildHash: hash, channel })) {
			state = insightsStep(state, { on: "refused" });
			return false;
		}
		const running = state.at === "untried" ? null : state.delivery;
		if (state.at !== "on") native.flush();
		// Core delivers only when asked, and never waits.
		state = insightsStep(state, { on: "accepted", delivery: running ?? setInterval(() => native.flush(), DELIVERY_MS) });
		return true;
	}

	const Insights = {
		/** Sets Insights up. Without your own apiUrl nothing is collected or sent. */
		configure,
		/** Queues an event. False when Insights is off or the event isn't valid. */
		track(name: string, properties: InsightsProperties = {}): boolean {
			return initialize() && validInsightsEventName(name) && validInsightsProperties(properties) && native.track(name, properties);
		},
		/** Adds an opaque user id to later events. */
		identify(userId: string): void { if (initialize()) native.identify(userId); },
		/** Leaves the user id out of later events. */
		reset(): void { if (initialize()) native.reset(); },
		/** The user's choice, which is remembered. Turning it off also drops events that wait. */
		setEnabled(enabled: boolean): void { if (initialize()) native.setEnabled(enabled); },
		getInstallationId(): string | null { return initialize() ? native.getInstallationId() : null; },
		/** Asks for delivery without waiting for it. */
		flush(): void { if (initialize()) native.flush(); },
	};
	return { Insights, initialize };
}

const made = createInsights(insightsNative, bundle, identityFolder);
export const Insights = made.Insights;
export const initializeInsights = made.initialize;
