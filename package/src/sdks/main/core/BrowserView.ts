// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { prepareResources, type WebviewResources } from "../proc/webviewResources.ts";
import type { DownloadSaveOptions, DownloadStatus, WebviewDownloadHandler } from "../proc/webviewDownloads.ts";
import { prepareWebviewPolicy, type WebviewPolicy } from "../proc/webviewPolicy.ts";
import { DesktopError } from "../proc/windowDisplay.ts";
import { call, on } from "../proc/core.ts";
import { desktopViewClosed } from "../proc/desktopNative.ts";
import { utf8 } from "../proc/filePaths.ts";
import { microtask } from "../proc/microtask.ts";
import {
	getRpcTransport, getWebviewLifecycleState, onWebviewLifecycle,
	webviewDownloads, webviewOutput, webviewPolicy, webviewRequest,
} from "../proc/webviewNative.ts";
import type { WebviewLifecycleHandler, WebviewLifecycleState } from "../proc/webviewLifecycle.ts";
import electrobunEventEmitter from "../events/eventEmitter.ts";
import {
	type ElectrobunRPCSchema,
	type ElectrobunRPCConfig,
	type RPCWithTransport,
	defineElectrobunRPC,
} from "../../../shared/rpc.ts";
import { BuildConfig } from "./BuildConfig.ts";
import {
	sendMessageToWebviewViaSocket,
	removeSocketForWebview,
} from "./Socket.ts";
import type {
	WebviewOutputCapabilities, WebviewPrintOptions, WebviewPrintResult,
	WebviewPDFOptions, WebviewPNGOptions, WebviewExportResult,
} from "../proc/webviewOutput.ts";

const BrowserViewMap: {
	[id: number]: BrowserView<any>;
} = {};

const webviewTagCreatedEvent = Symbol("webview-tag-browser-view-created");

type QueuedWebviewMessage = {
	message: string;
	markSent: () => void;
	enqueuedAt: number;
	bytes: number;
};

const HOST_MESSAGE_SEND_BATCH_SIZE = 256;
const HOST_MESSAGE_SEND_BATCH_BYTES = 512 * 1024;
const HOST_MESSAGE_SEND_TURN_MS = 8;

export type BrowserViewOptions<T = undefined> = {
	/** Strict, native-verified main-document capabilities. Requires url and forces sandbox. */
	policy?: WebviewPolicy;
	/** Opt into streamed subresources for a single bundled CEF document. Forces sandbox. */
	resources?: WebviewResources;
	/** Opt in before navigation. Requested downloads must be accepted or cancelled within 30s. */
	onDownload?: WebviewDownloadHandler;
	url: string | null;
	html: string | null;
	preload: string | null;
	viewsRoot: string | null;
	allowedProtocols: {
		views?: boolean;
		appData?: boolean;
	};
	renderer: "native" | "cef";
	partition: string | null;
	frame: {
		x: number;
		y: number;
		width: number;
		height: number;
	};
	rpc: T;
	hostWebviewId: number;
	autoResize: boolean;
	windowId: number;
	navigationRules: string | null;
	// Sandbox mode: when true, disables RPC and only allows event emission
	// Use for untrusted content (remote URLs) to prevent malicious sites from
	// accessing internal APIs, creating OOPIFs, or communicating with Bun
	sandbox: boolean;
	// Set transparent on the AbstractView at creation (before first paint)
	startTransparent: boolean;
	// Set passthrough on the AbstractView at creation (before first paint)
	startPassthrough: boolean;
	// Enables macOS system spell checking for native WKWebView content.
	// Unsupported renderers/platforms leave their behavior unchanged.
	spellCheck: boolean;
	// renderer:
};

export type BrowserViewCreatedHandler = (view: BrowserView) => void;

const buildConfig = BuildConfig.getSync();

const defaultOptions: Partial<Omit<BrowserViewOptions, "rpc">> = {
	url: null,
	html: null,
	preload: null,
	viewsRoot: null,
	allowedProtocols: { views: true, appData: false },
	renderer: buildConfig.defaultRenderer,
	frame: {
		x: 0,
		y: 0,
		width: 800,
		height: 600,
	},
};
/** "making" until core has the view, "live" while it can be steered, "removed" from then on. */
export type ViewLife = "making" | "live" | "removed";
export type ViewLifeEvent = "made" | "remove";

/** Every legal step. Any other pair changes nothing: a removed view stays removed. */
export function viewLifeStep(was: ViewLife, event: ViewLifeEvent): ViewLife {
	if (was === "making" && event === "made") return "live";
	if (was === "live" && event === "remove") return "removed";
	return was;
}

export class BrowserView<T extends RPCWithTransport = RPCWithTransport> {
	id = 0;
	hostWebviewId: number | undefined;
	windowId!: number;
	renderer!: "cef" | "native";
	url: string | null = null;
	html: string | null = null;
	preload: string | null = null;
	viewsRoot: string | null = null;
	allowedProtocols: { views: boolean; appData: boolean } = {
		views: true,
		appData: false,
	};
	partition: string | null = null;
	autoResize: boolean = true;
	frame: {
		x: number;
		y: number;
		width: number;
		height: number;
	} = {
		x: 0,
		y: 0,
		width: 800,
		height: 600,
	};
	secretKey!: Uint8Array;
	rpc: T | undefined;
	rpcHandler: ((msg: unknown) => void) | undefined;
	hostMessageSendQueue: QueuedWebviewMessage[] = [];
	flushingHostMessageSendQueue: boolean = false;
	/** Only the policy's requests reach the host: no RPC, no HTML. */
	private strict = false;
	private downloadsEnabled = false;
	private hostMessageQueuedBytes = 0;
	private hostMessageEnqueued = 0;
	private hostMessageDrained = 0;
	private hostMessagePeakQueuedBytes = 0;
	private hostMessagePeakQueuedCount = 0;
	navigationRules: string | null = null;
	// Sandbox mode disables RPC and only allows event emission (for untrusted content)
	sandbox: boolean = false;
	startTransparent: boolean = false;
	startPassthrough: boolean = false;
	spellCheck: boolean = false;
	/** Where the view is in its life. Only `viewLifeStep` changes it. */
	life: ViewLife = "making";
	get isRemoved(): boolean { return this.life === "removed"; }

	get ptr(): number | null {
		if (this.isRemoved) {
			return null;
		}
		return webviewRequest.getWebviewPointer({ id: this.id });
	}

	constructor(options: Partial<BrowserViewOptions<T>> = defaultOptions) {
		const { policy, resources, onDownload } = options;
		if (onDownload !== undefined) {
			webviewDownloads.assertAvailable(onDownload);
			this.downloadsEnabled = true;
		}
		const prepared = policy === undefined ? undefined : prepareWebviewPolicy(policy, options);
		if (prepared) {
			webviewPolicy.assertAvailable();
			this.strict = true;
		}

		if (resources !== undefined) {
			prepareResources(resources, options);
			// WebKit can't tell which document asks for a stream.
			throw new DesktopError("unavailable");
		}

		this.url = options.url || defaultOptions.url || null;
		this.html = options.html || defaultOptions.html || null;
		this.preload = options.preload || defaultOptions.preload || null;
		this.viewsRoot = options.viewsRoot || defaultOptions.viewsRoot || null;
		this.allowedProtocols = {
			views: options.allowedProtocols?.views ?? true,
			appData: options.allowedProtocols?.appData ?? false,
		};
		this.frame = {
			x: options.frame?.x ?? defaultOptions.frame!.x,
			y: options.frame?.y ?? defaultOptions.frame!.y,
			width: options.frame?.width ?? defaultOptions.frame!.width,
			height: options.frame?.height ?? defaultOptions.frame!.height,
		};
		this.rpc = options.rpc;
		this.secretKey = crypto.getRandomValues(new Uint8Array(32));
		this.partition = options.partition || null;
		this.hostWebviewId = options.hostWebviewId;
		this.windowId = options.windowId ?? 0;
		this.autoResize = options.autoResize === false ? false : true;
		this.navigationRules = options.navigationRules || null;
		this.renderer = options.renderer ?? defaultOptions.renderer ?? "native";
		this.sandbox = options.sandbox ?? false;
		this.startTransparent = options.startTransparent ?? false;
		this.startPassthrough = options.startPassthrough ?? false;
		this.spellCheck = options.spellCheck ?? false;

		if (prepared) {
			this.url = this.html = this.preload = null;
			this.sandbox = true;
			this.rpc = undefined;
			this.hostWebviewId = undefined;
			this.allowedProtocols = { views: prepared.origin.startsWith("views://"), appData: false };
		}
		this.id = this.init();
		this.life = viewLifeStep(this.life, "made");
		BrowserViewMap[this.id] = this;
		let rpcBound = false;
		try {
			if (prepared) webviewPolicy.configure(this.id, prepared);
			if (onDownload !== undefined) webviewDownloads.configure(this.id, this.windowId, onDownload);
			// Core can reject creation or profile setup. Leave the caller's
			// transport alone until the view exists, then bind synchronously
			// before deferred navigation or queued native messages can run.
			if (!prepared) {
				this.initializeRpcTransport();
				rpcBound = true;
			}
			if (prepared || onDownload !== undefined) {
				const url = prepared?.url ?? this.url;
				if (url && !this.html) this.loadURL(url);
			}
			if (this.html) this.loadHTML(this.html);
		} catch (error) {
			// remove() only owns the transport after a successful bind.
			if (!rpcBound) this.rpc = undefined;
			this.remove();
			throw error;
		}
	}

	init() {
		return webviewRequest.createWebview({
			windowId: this.windowId,
			hostWebviewId: this.hostWebviewId ?? null,
			renderer: this.renderer,
			// todo: consider sending secretKey as base64
			secretKey: this.secretKey.toString(),
			partition: this.partition,
			// Defer navigation until all requested native controls are installed.
			url: this.html || this.downloadsEnabled ? null : this.url,
			preload: this.preload,
			viewsRoot: this.viewsRoot,
			allowedProtocols: this.allowedProtocols,
			frame: {
				width: this.frame.width,
				height: this.frame.height,
				x: this.frame.x,
				y: this.frame.y,
			},
			autoResize: this.autoResize,
			navigationRules: this.navigationRules,
			sandbox: this.sandbox,
			startTransparent: this.startTransparent,
			startPassthrough: this.startPassthrough,
			spellCheck: this.spellCheck,
			// transparent is looked up from parent window in native.ts
		});
	}

	initializeRpcTransport() {
		if (this.strict) throw new DesktopError("denied");
		if (!this.rpc) {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			this.rpc = BrowserView.defineRPC({
				handlers: { requests: {}, messages: {} },
			}) as any;
		}

		this.rpc!.setTransport(this.createTransport());
	}

	sendHostMessageToWebviewViaExecute(jsonMessage: unknown) {
		if (this.strict) throw new DesktopError("denied");
		const stringifiedMessage =
			typeof jsonMessage === "string"
				? jsonMessage
				: JSON.stringify(jsonMessage);
		// todo (yoav): make this a shared const with the browser api
		const wrappedMessage = `window.__electrobun.receiveMessageFromHost(${stringifiedMessage})`;
		this.executeJavascript(wrappedMessage);
	}

	private sendHostMessagesToWebviewViaExecute(jsonMessages: string[]) {
		if (jsonMessages.length === 0) return;

		const wrappedMessages = jsonMessages
			.map(
				(message) =>
					`window.__electrobun.receiveMessageFromHost(${message});`,
			)
			.join("\n");
		this.executeJavascript(wrappedMessages);
	}

	sendInternalHostMessageViaExecute(jsonMessage: unknown) {
		const stringifiedMessage =
			typeof jsonMessage === "string"
				? jsonMessage
				: JSON.stringify(jsonMessage);
		// todo (yoav): make this a shared const with the browser api
		const wrappedMessage = `window.__electrobun.receiveInternalMessageFromHost(${stringifiedMessage})`;
		this.executeJavascript(wrappedMessage);
	}

	executeJavascript(js: string) {
		if (!this.ptr || this.isRemoved) {
			return;
		}
		webviewRequest.evaluateJavascriptWithNoCompletion({ id: this.id, js });
	}

	loadURL(url: string) {
		this.url = url;
		webviewRequest.loadURLInWebView({ id: this.id, url: this.url });
	}

	loadHTML(html: string) {
		if (this.strict) throw new DesktopError("denied");
		if (this.isRemoved) return;
		this.html = html;
		webviewRequest.loadHTMLInWebView({ id: this.id, html });
	}

	/** Query the current renderer without opening dialogs or starting output. */
	getOutputCapabilities(): WebviewOutputCapabilities | null {
		return webviewOutput.capabilities(this);
	}

	/** Request a native print dialog. On printLaunchOnly renderers, success
	 * means the dialog launch was accepted. Abort cannot retract submission. */
	print(options: WebviewPrintOptions = {}): Promise<WebviewPrintResult> {
		return webviewOutput.run(this, 1, options);
	}

	/** Export to a new absolute .pdf path. With saveAs, navigation during
	 * destination selection cancels the export, even on a same-URL reload. */
	exportPDF(options: WebviewPDFOptions): Promise<WebviewExportResult> {
		return webviewOutput.run(this, 2, options);
	}

	/** Capture the visible WebView viewport to a new .png file.
	 * Save As requires native document tracking and cancels on navigation. */
	capturePNG(options: WebviewPNGOptions): Promise<WebviewExportResult> {
		return webviewOutput.run(this, 4, options);
	}

	canGoBack(): boolean {
		return !this.isRemoved && webviewRequest.webviewCanGoBack({ id: this.id });
	}

	canGoForward(): boolean {
		return !this.isRemoved && webviewRequest.webviewCanGoForward({ id: this.id });
	}

	goBack(): void {
		if (!this.isRemoved) webviewRequest.webviewGoBack({ id: this.id });
	}

	goForward(): void {
		if (!this.isRemoved) webviewRequest.webviewGoForward({ id: this.id });
	}

	reload(): void {
		if (!this.isRemoved) webviewRequest.webviewReload({ id: this.id });
	}

	focus(): void {
		if (!this.isRemoved) webviewRequest.webviewFocus({ id: this.id });
	}

	setNavigationRules(rules: string[]) {
		this.navigationRules = JSON.stringify(rules);
		const rulesJson = JSON.stringify(rules);
		webviewRequest.setWebviewNavigationRules({ id: this.id, rulesJson });
	}

	/**
	 * Toggles macOS system spell checking for native WKWebView content.
	 * Returns false when the current renderer/platform does not support it.
	 */
	setSpellCheck(enabled: boolean): boolean {
		this.spellCheck = enabled;
		return webviewRequest.webviewSetSpellCheck({ id: this.id, enabled });
	}

	findInPage(
		searchText: string,
		options?: { forward?: boolean; matchCase?: boolean },
	) {
		const forward = options?.forward ?? true;
		const matchCase = options?.matchCase ?? false;
		webviewRequest.webviewFindInPage({
			id: this.id,
			searchText,
			forward,
			matchCase,
		});
	}

	stopFindInPage() {
		webviewRequest.webviewStopFind({ id: this.id });
	}

	openDevTools() {
		webviewRequest.webviewOpenDevTools({ id: this.id });
	}

	closeDevTools() {
		webviewRequest.webviewCloseDevTools({ id: this.id });
	}

	toggleDevTools() {
		webviewRequest.webviewToggleDevTools({ id: this.id });
	}

	/**
	 * Set the page zoom level (similar to browser zoom).
	 * @param zoomLevel - The zoom level (1.0 = 100%, 1.5 = 150%, etc.)
	 */
	setPageZoom(zoomLevel: number) {
		webviewRequest.webviewSetPageZoom({ id: this.id, zoomLevel });
	}

	/**
	 * Get the current page zoom level.
	 * @returns The current zoom level (1.0 = 100%)
	 */
	getPageZoom(): number {
		return webviewRequest.webviewGetPageZoom({ id: this.id });
	}

	/** Approve a pending request with an absolute, host-selected destination. */
	acceptDownload(downloadId: number, destination: string): DownloadStatus {
		if (this.isRemoved) return "invalid_handle";
		return webviewDownloads.control(this.id, downloadId, "accept", destination);
	}

	/** Prompt in this view's window. Dismissal or failed preflight cancels the download. */
	saveDownloadAs(downloadId: number, options?: DownloadSaveOptions): Promise<DownloadStatus> {
		if (this.isRemoved) return Promise.resolve("invalid_handle");
		return webviewDownloads.save(this.id, downloadId, options);
	}

	cancelDownload(downloadId: number): DownloadStatus {
		if (this.isRemoved) return "invalid_handle";
		return webviewDownloads.control(this.id, downloadId, "cancel");
	}

	pauseDownload(downloadId: number): DownloadStatus {
		if (this.isRemoved) return "invalid_handle";
		return webviewDownloads.control(this.id, downloadId, "pause");
	}

	resumeDownload(downloadId: number): DownloadStatus {
		if (this.isRemoved) return "invalid_handle";
		return webviewDownloads.control(this.id, downloadId, "resume");
	}

	// todo (yoav): move this to a class that also has off, append, prepend, etc.
	// name should only allow browserView events
	// Note: normalize event names to willNavigate instead of ['will-navigate'] to save
	// 5 characters per usage and allow minification to be more effective.
	on(
		name:
			| "will-navigate"
			| "did-navigate"
			| "did-navigate-in-page"
			| "did-commit-navigation"
			| "dom-ready"
			| "download-started"
			| "download-progress"
			| "download-completed"
			| "download-failed",
		handler: (event: unknown) => void,
	) {
		const specificName = `${name}-${this.id}`;
		electrobunEventEmitter.on(specificName, handler);
	}

	createTransport() {
		if (this.strict) throw new DesktopError("denied");
		const that = this;

		return {
			send(message: any) {
				return that.queueHostMessageToWebview(message);
			},
			registerHandler(handler: (msg: unknown) => void) {
				if (that.isRemoved) {
					return;
				}
				that.rpcHandler = handler;
			},
		};
	}

	queueHostMessageToWebview(message: unknown): Promise<void> {
		if (this.strict) return Promise.reject(new DesktopError("denied"));
		return new Promise((markSent) => {
			if (!this.ptr || this.isRemoved) {
				markSent();
				return;
			}

			// Serialize once when queued: retain the wire packet rather than its
			// potentially much larger application object graph.
			let serialized: string;
			try {
				serialized = JSON.stringify(message);
				if (serialized === undefined) throw new TypeError("RPC packet is not JSON serializable");
			} catch (error) {
				console.error("host: failed to serialize message to webview", error);
				markSent();
				return;
			}
			const bytes = utf8(serialized);
			this.hostMessageSendQueue.push({ message: serialized, markSent, enqueuedAt: Date.now(), bytes });
			this.hostMessageQueuedBytes += bytes;
			this.hostMessageEnqueued++;
			this.hostMessagePeakQueuedBytes = Math.max(this.hostMessagePeakQueuedBytes, this.hostMessageQueuedBytes);
			this.hostMessagePeakQueuedCount = Math.max(this.hostMessagePeakQueuedCount, this.hostMessageSendQueue.length);
			this.scheduleHostMessageFlush();
		});
	}

	private hasQueuedHostMessages() {
		return this.hostMessageSendQueue.length > 0;
	}

	private takeQueuedHostMessageBatch() {
		const queue = this.hostMessageSendQueue;
		let count = 0;
		let bytes = 0;
		while (count < queue.length && count < HOST_MESSAGE_SEND_BATCH_SIZE) {
			const nextBytes = queue[count]!.bytes;
			// A single oversized packet must still make progress.
			if (count > 0 && bytes + nextBytes > HOST_MESSAGE_SEND_BATCH_BYTES) break;
			bytes += nextBytes;
			count++;
		}
		this.hostMessageQueuedBytes -= bytes;
		this.hostMessageDrained += count;
		return queue.splice(0, count);
	}

	private scheduleHostMessageFlush() {
		if (this.flushingHostMessageSendQueue) return;

		this.flushingHostMessageSendQueue = true;
		microtask(() => void this.flushHostMessageSendQueue());
	}

	/** Answers false when the page has no open socket. */
	sendThroughSocket(message: string): boolean {
		return sendMessageToWebviewViaSocket(this.id, message, true);
	}

	private sendQueuedHostMessageBatch(
		queuedMessages: QueuedWebviewMessage[],
	) {
		// Only a configured native-only runtime can bypass socket attempts.
		// A WebSocket that is still connecting must be retried for later packets.
		if (getRpcTransport() !== "native") {
			for (const queuedMessage of queuedMessages) {
				try {
					if (
						!this.sendThroughSocket(queuedMessage.message)
					) {
						this.sendHostMessageToWebviewViaExecute(queuedMessage.message);
					}
				} catch (error) {
					console.error("host: failed to send message to webview", error);
				} finally {
					queuedMessage.markSent();
				}
			}
			return;
		}

		try {
			this.sendHostMessagesToWebviewViaExecute(
				queuedMessages.map(({ message }) => message),
			);
		} catch (error) {
			console.error("host: failed to send messages to webview", error);
		} finally {
			for (const { markSent } of queuedMessages) markSent();
		}
	}

	async flushHostMessageSendQueue() {
		try {
			let turnStarted = performance.now();
			while (this.hasQueuedHostMessages() && !this.isRemoved) {
				const batch = this.takeQueuedHostMessageBatch();
				this.sendQueuedHostMessageBatch(batch);

				if (this.hasQueuedHostMessages() && performance.now() - turnStarted >= HOST_MESSAGE_SEND_TURN_MS) {
					// Limit each turn so input remains responsive.
					await new Promise<void>((resolve) => setTimeout(resolve, 0));
					turnStarted = performance.now();
				}
			}
		} finally {
			this.flushingHostMessageSendQueue = false;
			if (this.isRemoved) {
				this.resolveQueuedHostMessages();
			} else if (this.hasQueuedHostMessages()) {
				this.scheduleHostMessageFlush();
			}
		}
	}

	/** Host queue only; bytes are serialized UTF-8, not retained heap size.
	 * Drained means handed to the native transport, not rendered by the WebView. */
	getHostMessageQueueStats() {
		const oldest = this.hostMessageSendQueue[0]?.enqueuedAt ?? Infinity;
		return {
			queuedMessages: this.hostMessageSendQueue.length,
			queuedBytes: this.hostMessageQueuedBytes,
			oldestMessageAgeMs: Number.isFinite(oldest) ? Math.max(0, Date.now() - oldest) : 0,
			enqueuedMessages: this.hostMessageEnqueued,
			drainedMessages: this.hostMessageDrained,
			peakQueuedMessages: this.hostMessagePeakQueuedCount,
			peakQueuedBytes: this.hostMessagePeakQueuedBytes,
		};
	}

	private resolveQueuedHostMessages() {
		this.hostMessageQueuedBytes = 0;
		const messages = this.hostMessageSendQueue;
		this.hostMessageSendQueue = [];
		for (const entry of messages) entry.markSent();
	}

	remove() {
		const was = this.life;
		this.life = viewLifeStep(was, "remove");
		if (was !== "live") return;
		if (this.downloadsEnabled) webviewDownloads.remove(this.id);
		this.resolveQueuedHostMessages();
		// Drop JS-side references first so late callbacks cannot target a stale view.
		delete BrowserViewMap[this.id];
		if (this.strict) webviewPolicy.remove(this.id);
		else removeSocketForWebview(this.id);
		try {
			this.rpc?.setTransport({
				send() {},
				registerHandler() {},
				unregisterHandler() {},
			});
		} finally {
			// A transport of the app's that throws here must not keep the native view: nobody could remove it again.
			this.rpcHandler = undefined;
			try {
				webviewRequest.webviewRemove({ id: this.id });
			} catch (error) {
				console.error(`Error removing webview ${this.id}:`, error);
			}
			desktopViewClosed(this.id);
		}
	}

	/**
	 * Observe native main-document events for all views in the trusted app.
	 * Subscribe before creating windows. Filter
	 * by webviewId and check sequence gaps if you need to detect queue overflow.
	 * On renderer-gone, remove the view and create a new one with a fresh ID.
	 * Returns an unsubscribe function or null when native events are unavailable.
	 */
	static onLifecycle(handler: WebviewLifecycleHandler): (() => void) | null {
		return onWebviewLifecycle(handler);
	}

	/** Read current native main-document state without consuming events.
	 * Register BrowserView.onLifecycle before creating the view. Returns null
	 * if no state has been observed, the view was removed or Core lacks support. */
	getLifecycleState(): WebviewLifecycleState | null {
		return this.isRemoved ? null : getWebviewLifecycleState(this.id);
	}

	static getById(id: number) {
		return BrowserViewMap[id];
	}

	// Core can create webviews before anyone has constructed a JS wrapper for them.
	// Use this in native/runtime paths that need to ensure a wrapper exists.
	static ensureWrapped<T extends RPCWithTransport = RPCWithTransport>(
		id: number,
		options: Partial<BrowserViewOptions<T>> = {},
	) {
		if (options.policy !== undefined || options.resources !== undefined || options.onDownload !== undefined) throw new DesktopError("denied");
		return (
			(BrowserViewMap[id] as BrowserView<T> | undefined) ??
			BrowserView.adoptExisting(id, options)
		);
	}

	static adoptExisting<T extends RPCWithTransport = RPCWithTransport>(
		id: number,
		options: Partial<BrowserViewOptions<T>> = {},
	) {
		if (options.policy !== undefined || options.resources !== undefined || options.onDownload !== undefined) throw new DesktopError("denied");
		const existing = BrowserViewMap[id] as BrowserView<T> | undefined;
		if (existing) {
			return existing;
		}

		const ptr = webviewRequest.getWebviewPointer({ id });
		if (!ptr) {
			return undefined;
		}

		const view = Object.create(BrowserView.prototype) as BrowserView<T>;
		view.id = id;
		view.hostWebviewId = options.hostWebviewId;
		view.windowId = options.windowId ?? 0;
		view.renderer = options.renderer ?? defaultOptions.renderer ?? "native";
		view.url = options.url ?? defaultOptions.url ?? null;
		view.html = options.html ?? defaultOptions.html ?? null;
		view.preload = options.preload ?? defaultOptions.preload ?? null;
		view.viewsRoot = options.viewsRoot ?? defaultOptions.viewsRoot ?? null;
		view.partition = options.partition ?? null;
		view.frame = {
			x: options.frame?.x ?? defaultOptions.frame!.x,
			y: options.frame?.y ?? defaultOptions.frame!.y,
			width: options.frame?.width ?? defaultOptions.frame!.width,
			height: options.frame?.height ?? defaultOptions.frame!.height,
		};
		// Core made the key itself and keeps it.
		view.secretKey = new Uint8Array(0);
		view.rpc = options.rpc;
		view.rpcHandler = undefined;
		view.hostMessageSendQueue = [];
		view.flushingHostMessageSendQueue = false;
		view.hostMessageQueuedBytes = 0;
		view.hostMessageEnqueued = 0;
		view.hostMessageDrained = 0;
		view.hostMessagePeakQueuedBytes = 0;
		view.hostMessagePeakQueuedCount = 0;
		view.autoResize = options.autoResize === false ? false : true;
		view.navigationRules = options.navigationRules ?? null;
		view.sandbox = options.sandbox ?? false;
		view.startTransparent = options.startTransparent ?? false;
		view.startPassthrough = options.startPassthrough ?? false;
		view.spellCheck = options.spellCheck ?? false;
		// Core has it already.
		view.life = viewLifeStep("making", "made");
		BrowserViewMap[id] = view as BrowserView<any>;
		return view;
	}

	static getAll() {
		return Object.values(BrowserViewMap);
	}

	/**
	 * Listen for BrowserViews created by <dominion-webview> tags.
	 * The handler runs before the first message from the view's page is delivered.
	 */
	static on(name: "created", handler: BrowserViewCreatedHandler) {
		electrobunEventEmitter.on(webviewTagCreatedEvent, handler);
		return () => BrowserView.off(name, handler);
	}

	static off(_name: "created", handler: BrowserViewCreatedHandler) {
		electrobunEventEmitter.off(webviewTagCreatedEvent, handler);
	}

	static defineRPC<Schema extends ElectrobunRPCSchema>(
		config: ElectrobunRPCConfig<Schema, "bun">,
	) {
		return defineElectrobunRPC("bun", config);
	}
}

// Core made this view for a tag, which already has its id.
on("webviewTagCreated", ({ id, hostWebviewId, windowId, url }) => {
	const view = BrowserView.adoptExisting(id, { hostWebviewId, windowId, url: url || null, autoResize: false });
	if (!view) return;
	view.initializeRpcTransport();
	electrobunEventEmitter.emit(webviewTagCreatedEvent, view);
});

// Its tag left the page, or its window closed.
on("webviewRemoved", ({ id }) => BrowserView.getById(id)?.remove());

function deliverHostMessages(): void {
	// One batch per turn, so a page that never stops can't hold up the rest.
	const batch = call<{ webviewId: number; message: string }[] | null>("popQueuedHostMessageBatch", { maxCount: 256 });
	if (!batch) return;
	setTimeout(deliverHostMessages, 0);
	for (const { webviewId, message } of batch) {
		try {
			const text = message.trim();
			// The handler is async: what it throws about a page's message must not count as the app's own lost rejection, which ends it.
			if (text[0] === "{" || text[0] === "[") Promise.resolve(BrowserView.getById(webviewId)?.rpcHandler?.(JSON.parse(text))).catch((error) => console.error("a page's message was refused: ", error?.message ?? error));
		} catch (error) {
			console.error("error sending message to host: ", error);
		}
	}
}
on("hostMessageWake", deliverHostMessages);
call("setHostMessageWakeHandler", { enabled: true });
