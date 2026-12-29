// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { EventEmitter } from "./emitter.ts";
import windowEvents from "./windowEvents.ts";
import webviewEvents from "./webviewEvents.ts";
import trayEvents from "./trayEvents.ts";
import applicationEvents from "./ApplicationEvents.ts";
import ElectrobunEvent from "./event.ts";

class ElectrobunEventEmitter extends EventEmitter {
	constructor() {
		super();
	}

	// optionally pass in a specifier to make the event name specific.
	// eg: will-navigate is listened to globally for all webviews, but
	// will-navigate-1 is listened to for a specific webview with id 1
	emitEvent(
		ElectrobunEvent: ElectrobunEvent<any, any>,
		specifier?: number | string,
	) {
		if (specifier) {
			this.emit(`${ElectrobunEvent.name}-${specifier}`, ElectrobunEvent);
		} else {
			this.emit(ElectrobunEvent.name, ElectrobunEvent);
		}
	}

	events = {
		window: {
			...windowEvents,
		},
		webview: {
			...webviewEvents,
		},
		tray: {
			...trayEvents,
		},
		app: {
			...applicationEvents,
		},
	};
}

export const electrobunEventEmitter = new ElectrobunEventEmitter();

export default electrobunEventEmitter;
