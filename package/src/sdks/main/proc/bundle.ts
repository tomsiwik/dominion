// What the running app knows about itself from its own bundle.
import { call, CoreError } from "./core.ts";

export type BundleVersion = {
	identifier: string; channel: string; version: string; hash: string; name: string;
	/** Insights settings from dominion.config. */
	insights?: { appId: string; apiUrl: string; enabled?: boolean };
};
export type Bundle = {
	/** Contents/Resources */
	resources: string;
	/** The app's own folder in Application Support, one for each channel. */
	dataFolder: string;
	version: BundleVersion;
};

let known: Bundle | undefined;

/** Null when the program doesn't run from an app bundle. */
export function bundle(): Bundle | null {
	try { return (known ??= call<Bundle>("bundleInfo")); }
	catch (error) {
		if (error instanceof CoreError) return null;
		throw error;
	}
}

export function resourcesDir(): string {
	const found = bundle();
	if (!found) throw new CoreError({ error: "unavailable", message: "The program does not run from an app bundle" });
	return found.resources;
}

/** The folder for the installation id and Insights. */
export const identityFolder = (): string | null => {
	const found = bundle();
	return found && `${found.dataFolder}/insights`;
};
