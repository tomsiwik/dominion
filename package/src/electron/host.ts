/** What menus, dialogs and the other system modules need from the app and its windows. app.ts, window.ts and protocol.ts assign these. */
export const host: {
	appName(): string;
	isReady(): boolean;
	quit(): void;
	/** Quits as app.quit does, and runs `install` in place of the plain end. */
	quitAndInstall(install: () => Promise<unknown>): void;
	/** The focused BrowserWindow. */
	focusedWindow(): any;
	/** The SDK's window id of a BaseWindow. Undefined for anything else. */
	windowOf(value: unknown): number | undefined;
	/** The answer of a handler from protocol.handle. Undefined when none has the address's scheme. */
	protocolFetch(request: Request): Promise<Response> | undefined;
} = {
	appName: () => "Dominion",
	isReady: () => true,
	quit: () => { throw new Error("The app module is not loaded"); },
	quitAndInstall: () => { throw new Error("The app module is not loaded"); },
	focusedWindow: () => undefined,
	windowOf: () => undefined,
	protocolFetch: () => undefined,
};
