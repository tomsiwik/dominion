// The modules and classes of Electron that Dominion doesn't have. They are there, and say so when they are used.
import { complete } from "./base.ts";
import { unsupported } from "./unsupported.ts";

const module = (type: string, label = type[0]!.toLowerCase() + type.slice(1)): any => complete({}, type, [], false, label);
function none(type: string): any {
	class Missing { constructor() { unsupported(`new ${type}`); } }
	Object.defineProperty(Missing, "name", { value: type });
	return complete(Missing, type, [], true);
}

export const contentTracing = module("ContentTracing");
export const crashReporter = module("CrashReporter");
export const inAppPurchase = module("InAppPurchase");
export const localAIHandler = module("LocalAIHandler");
export const netLog = module("NetLog");
export const pushNotifications = module("PushNotifications");
export const sharedTexture = module("SharedTexture");
export const BrowserView = none("BrowserView");
export const ImageView = none("ImageView");
export const IpcMainServiceWorker = none("IpcMainServiceWorker");
export const ShareMenu = none("ShareMenu");
export const TouchBar = none("TouchBar");
