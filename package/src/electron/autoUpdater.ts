// autoUpdater on the SDK's Updater. Where updates come from is in the app's build configuration, not in setFeedURL.
import { Updater } from "../sdks/main/core/Updater.ts";
import { complete } from "./base.ts";
import { event } from "./event.ts";
import EventEmitter from "./events.ts";
import { host } from "./host.ts";

/** The part of the SDK's Updater used here. */
type Source = Pick<typeof Updater, "checkForUpdate" | "downloadUpdate" | "applyUpdate" | "updateInfo" | "channelBucketUrl">;

/** "rechecking" is a check while an update from before waits to be installed. */
export type Update = "idle" | "checking" | "ready" | "rechecking";
/** "downloaded" is sent just before 'update-downloaded'; "done" when a check ends in any way. */
export type UpdateEvent = "check" | "downloaded" | "done";
/** Every legal step. Any other pair changes nothing. */
export function updateAfter(state: Update, event: UpdateEvent): Update {
	switch (event) {
		case "check": return state === "idle" ? "checking" : state === "ready" ? "rechecking" : state;
		case "downloaded": return state === "idle" ? state : "ready";
		case "done": return state === "checking" ? "idle" : state === "rechecking" ? "ready" : state;
	}
}

export class AutoUpdater extends EventEmitter {
	#from: Source;
	#state: Update = "idle";
	#step(event: UpdateEvent): Update { return (this.#state = updateAfter(this.#state, event)); }
	constructor(from: Source = Updater) {
		super();
		this.#from = from;
	}
	/** Checks, and downloads what it finds. The events tell how it went. */
	checkForUpdates(): void {
		const was = this.#state;
		if (this.#step("check") === was) return;
		try {
			this.emit("checking-for-update");
		} catch (error) {
			this.#step("done");
			throw error;
		}
		this.#check().catch((error) => this.#failed(error)).finally(() => void this.#step("done"));
	}
	#failed(error: unknown): void {
		const e = error instanceof Error ? error : new Error(String(error));
		// An app that doesn't listen shouldn't die of a missing network.
		if (this.listenerCount("error")) this.emit("error", e, e.message);
		else console.error("The update failed:", e);
	}
	async #check(): Promise<void> {
		const found = await this.#from.checkForUpdate();
		if (found.error) throw new Error(found.error);
		if (!found.updateAvailable) return void this.emit("update-not-available");
		this.emit("update-available");
		await this.#from.downloadUpdate();
		const now = this.#from.updateInfo();
		if (now.error || !now.updateReady) throw new Error(now.error || "The update could not be downloaded");
		const url = await this.#from.channelBucketUrl();
		this.#step("downloaded");
		this.emit("update-downloaded", event(), "", now.version, new Date(), url);
	}
	/** Goes the app's way out: 'before-quit', the windows, 'will-quit' and 'quit'. Then the update is applied, which ends the program. */
	quitAndInstall(): void {
		if (this.#state !== "ready" && this.#state !== "rechecking") throw new Error("No update available, can't quit and install");
		this.emit("before-quit-for-update");
		host.quitAndInstall(() => this.#from.applyUpdate().catch((error) => this.#failed(error)));
	}
}
export const autoUpdater = complete(new AutoUpdater(), "AutoUpdater", ["before-quit-for-update", "checking-for-update", "error", "update-available", "update-downloaded", "update-not-available"], false, "autoUpdater");
