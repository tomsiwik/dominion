// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
// There is no default server here: an app that wants Insights names its own.
export type InsightsProperties = Record<string, string | number | boolean | null>;

/** Everyone who has the app can read this. Never put a secret key in it. */
export interface InsightsConfig {
	appId: string;
	/** Your own endpoint, exactly as events are posted to it. HTTPS, or HTTP to this Mac. */
	apiUrl: string;
	/** Off unless true. What the user chose with setEnabled wins. */
	enabled?: boolean;
}

export function validInsightsEventName(name: unknown): name is string {
	return typeof name === "string" && name.length <= 80 && /^[A-Za-z0-9][A-Za-z0-9_.: -]*$/.test(name) && !name.startsWith("dominion.app.");
}

/** At most 16 flat values: finite numbers, booleans, null, and text of up to 256 characters. */
export function validInsightsProperties(properties: unknown): properties is InsightsProperties {
	if (!properties || typeof properties !== "object" || Array.isArray(properties)) return false;
	const entries = Object.entries(properties);
	return entries.length <= 16 && entries.every(([key, value]) =>
		key.length <= 64 && /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(key)
		&& (value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && value.length <= 256)));
}
