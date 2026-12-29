// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { updaterConfiguration, updaterNative } from "../proc/updater.ts";
import { createUpdaterClient } from "./UpdaterClient.ts";
import { cancelQuitApproval, quitAfterApproval, requestQuitApproval, type QuitApproval } from "./Utils.ts";

export type { LocalUpdateInfo, UpdateInfo, UpdateStatusDetails, UpdateStatusEntry, UpdateStatusType } from "./UpdaterTypes.ts";

const client = createUpdaterClient<QuitApproval>({
	native: updaterNative,
	configuration: updaterConfiguration,
	requestQuitApproval,
	cancelQuitApproval,
	quitAfterApproval,
});

export const Updater = client.updater;
