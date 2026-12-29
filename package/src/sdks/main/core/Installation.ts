// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { identityFolder } from "../proc/bundle.ts";
import { installationNative } from "../proc/insights.ts";

export type InstallationConfig = { appId?: string; storagePath?: string };

let configured = false;

export const Installation = {
	/** This installation's id: 32 hex digits, made at the first call. It sends nothing. Null when it can't be stored. */
	getId(): string | null {
		return configured || Installation.configure({}) ? installationNative.getId() : null;
	},
	/** Optional: where to keep the id. */
	configure({ appId, storagePath }: InstallationConfig): boolean {
		const folder = storagePath ?? identityFolder();
		if (!folder) return false;
		return (configured = installationNative.configure({ appId, storagePath: folder }));
	},
};
