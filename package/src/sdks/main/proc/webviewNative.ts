// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
// Webviews on core. The wrapper class and what needs it are in core/BrowserView.ts.
import { preloadScript, preloadScriptSandboxed } from "../../../preload/compiled.ts";
import type { RpcTransport } from "../../../shared/rpcTransport.ts";
import { readRpcTransport } from "../core/RpcTransportConfig.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import { attempt } from "./answers.ts";
import { bytes, call, CoreError, on, status } from "./core.ts";
import { saveAs } from "./desktopNative.ts";
import { normalizeNavigationRules } from "./navigationRules.ts";
import { beforeStop } from "./quit.ts";
import { createDownloads } from "./webviewDownloads.ts";
import { webviewLifecycleObserver, type WebviewLifecycleHandler, type WebviewLifecycleState } from "./webviewLifecycle.ts";
import { createWebviewOutput } from "./webviewOutput.ts";
import { createWebviewPolicies } from "./webviewPolicy.ts";

const core = { call, status, bytes };

let rpcTransport: RpcTransport | undefined;
/** How pages and the host talk. It can't change once the first view exists. */
export const getRpcTransport = (): RpcTransport | undefined => rpcTransport;

function configureRuntime(): void {
	if (rpcTransport !== undefined) return;
	const transport = readRpcTransport();
	call("setWebviewHostTransportEnabled", { enabled: transport !== "native" });
	call("configureWebviewRuntime", { rpcPort: 0, preload: preloadScript, preloadSandboxed: preloadScriptSandboxed });
	rpcTransport = transport;
}

type Id = { id: number };

/** Does nothing when the view is gone, as in Electrobun. */
function tell(name: string, args: Id & Record<string, unknown>): void {
	try {
		call(name, args);
	} catch (error) {
		if (!(error instanceof CoreError) || error.status !== "invalid_handle") throw error;
	}
}

export type CreateWebview = {
	windowId: number;
	hostWebviewId: number | null;
	renderer: "cef" | "native";
	secretKey: string;
	url: string | null;
	partition: string | null;
	preload: string | null;
	viewsRoot: string | null;
	allowedProtocols: { views: boolean; appData: boolean };
	frame: { x: number; y: number; width: number; height: number };
	autoResize: boolean;
	navigationRules: string | null;
	sandbox: boolean;
	startTransparent: boolean;
	startPassthrough: boolean;
	spellCheck: boolean;
};

export const webviewRequest = {
	createWebview({ frame, allowedProtocols, hostWebviewId, url, partition, preload, viewsRoot, ...rest }: CreateWebview): number {
		const navigationRules = normalizeNavigationRules(rest.navigationRules);
		configureRuntime();
		call("setNextWebviewAllowedProtocols", allowedProtocols);
		return call<number>("createWebview", {
			...rest, ...frame, navigationRules,
			hostWebviewId: hostWebviewId ?? 0,
			url: url ?? "",
			partition: partition || "persist:default",
			preload: preload ?? "",
			viewsRoot: viewsRoot ?? "",
		});
	},
	/** A view's handle is its id. */
	getWebviewPointer: (p: Id): number | null => call("getWebviewPointer", p),
	/** Runs `script` before each page in a JavaScript world that the page can't see. Its messages arrive as "webviewWorld". */
	isolateWebview: (p: Id & { script: string }): boolean => call("isolateWebview", p),
	evaluateInIsolatedWorld: (p: Id & { js: string }): void => void call("evaluateInIsolatedWorld", p),
	evaluateJavascriptWithNoCompletion: (p: Id & { js: string }) => tell("evaluateJavaScriptWithNoCompletion", p),
	loadURLInWebView: (p: Id & { url: string }) => tell("loadURLInWebView", p),
	loadHTMLInWebView: (p: Id & { html: string }) => tell("loadHTMLInWebView", p),
	setWebviewNavigationRules: (p: Id & { rulesJson: string }) => tell("setWebviewNavigationRules", p),
	webviewCanGoBack: (p: Id): boolean => call("webviewCanGoBack", p),
	webviewCanGoForward: (p: Id): boolean => call("webviewCanGoForward", p),
	webviewGoBack: (p: Id) => tell("webviewGoBack", p),
	webviewGoForward: (p: Id) => tell("webviewGoForward", p),
	webviewReload: (p: Id) => tell("webviewReload", p),
	webviewFocus: (p: Id) => tell("webviewFocus", p),
	webviewSetSpellCheck: (p: Id & { enabled: boolean }): boolean => {
		const answer = attempt(() => call<boolean>("webviewSetSpellCheck", p));
		return answer.status === "ok" && answer.value;
	},
	webviewFindInPage: (p: Id & { searchText: string; forward: boolean; matchCase: boolean }) => tell("webviewFindInPage", p),
	webviewStopFind: (p: Id) => tell("webviewStopFind", p),
	webviewOpenDevTools: (p: Id) => tell("webviewOpenDevTools", p),
	webviewCloseDevTools: (p: Id) => tell("webviewCloseDevTools", p),
	webviewToggleDevTools: (p: Id) => tell("webviewToggleDevTools", p),
	webviewSetPageZoom: (p: Id & { zoomLevel: number }) => tell("webviewSetPageZoom", p),
	webviewGetPageZoom: (p: Id): number => call("webviewGetPageZoom", p),
	webviewRemove: (p: Id): void => {
		webviewOutput.close(p.id);
		call("webviewRemove", p);
	},
};

const lifecycle = webviewLifecycleObserver(core, (wake) => {
	if (status("electrobunSetWebviewLifecycleWakeHandler", { enabled: true }) !== "ok") return undefined;
	const stop = on("webviewLifecycle", ({ id }) => wake(id));
	return () => {
		stop();
		status("electrobunSetWebviewLifecycleWakeHandler", { enabled: false });
	};
});
export const onWebviewLifecycle = (handler: WebviewLifecycleHandler): (() => void) | null => lifecycle.subscribe(handler);
export const getWebviewLifecycleState = (id: number): WebviewLifecycleState | null => lifecycle.getState(id);

export const webviewPolicy = createWebviewPolicies(core, onWebviewLifecycle);
on("webviewRequest", ({ id }) => webviewPolicy.wake(id));

export const webviewDownloads = createDownloads(core, saveAs);
on("webviewDownload", ({ id }) => webviewDownloads.wake(id));

export const webviewOutput = createWebviewOutput(core, saveAs);
on("webviewOutput", () => webviewOutput.wake());

const { webview } = electrobunEventEmitter.events;
const makers: Record<string, (data: { detail: any }) => ReturnType<typeof webview.domReady>> = {
	"will-navigate": webview.willNavigate,
	"did-navigate": webview.didNavigate,
	"did-navigate-in-page": webview.didNavigateInPage,
	"did-commit-navigation": webview.didCommitNavigation,
	"dom-ready": webview.domReady,
	"new-window-open": webview.newWindowOpen as any,
	"host-message": webview.hostMessage,
	"download-started": webview.downloadStarted,
	"download-progress": webview.downloadProgress,
	"download-completed": webview.downloadCompleted,
	"download-failed": webview.downloadFailed,
};
const withJson = new Set(["new-window-open", "host-message", "download-started", "download-progress", "download-completed", "download-failed"]);

// Core has told the tag in the host page already.
on("webviewEvent", ({ id, name, detail }) => {
	// A page may send any name.
	if (!Object.hasOwn(makers, name)) return;
	let parsed = detail;
	if (withJson.has(name)) {
		try {
			parsed = JSON.parse(detail);
		} catch {
			// The text itself, as in Electrobun.
		}
	}
	const event = makers[name]!({ detail: parsed });
	electrobunEventEmitter.emitEvent(event);
	electrobunEventEmitter.emitEvent(event, id);
});

// Open requests, downloads and exports end when the app quits.
beforeStop(() => {
	webviewPolicy.stop();
	webviewDownloads.stop();
	webviewOutput.stop();
	lifecycle.stop();
});
