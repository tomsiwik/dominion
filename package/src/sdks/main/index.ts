// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import electobunEventEmmitter from "./events/eventEmitter.ts";
import { WindowState } from "./core/WindowState.ts";
export type { WindowMode, WindowPlacement } from "./core/WindowState.ts";
import { BrowserWindow, type WindowOptionsType } from "./core/BrowserWindow.ts";
import {
	BrowserView,
	type BrowserViewCreatedHandler,
	type BrowserViewOptions,
} from "./core/BrowserView.ts";
import { GpuWindow, type GpuWindowOptionsType } from "./core/GpuWindow.ts";
import { WGPUView, type WGPUViewOptions } from "./core/WGPUView.ts";
export type { TrayBoundsResult, TrayClick, TrayClickHandler, TrayMenuPosition, TrayMenuTrigger, TrayStatus } from "./proc/trayControls.ts";
import { NativeImage } from "./core/NativeImage.ts";
export type { NativeImageFormat, NativeImageInfo, NativeImageDecodeOptions } from "./core/NativeImage.ts";
import { Tray, type TrayOptions } from "./core/Tray.ts";
import * as ApplicationMenu from "./core/ApplicationMenu.ts";
import * as ContextMenu from "./core/ContextMenu.ts";
import * as Dock from "./core/Dock.ts";
import type { DockMenuClickedEvent } from "./core/Dock.ts";
import {
	Updater,
	type UpdateStatusType,
	type UpdateStatusEntry,
	type UpdateStatusDetails,
} from "./core/Updater.ts";
import * as Utils from "./core/Utils.ts";
import { Sidecar, SidecarError } from "./core/Sidecar.ts";
export type { SidecarOptions, SidecarExit, SidecarStatus } from "./core/Sidecar.ts";
export { encodeSidecarFrame, SidecarFrameDecoder, SidecarRPC, SidecarRPCError, type SidecarFrame } from "./core/SidecarProtocol.ts";
import type {
	MessageBoxOptions,
	MessageBoxResponse,
	NotificationOptions,
} from "./core/Utils.ts";
import {
	type RPCSchema,
	type RPCRequestOptions,
	type ElectrobunRPCSchema,
	createRPC,
	defineElectrobunRPC,
} from "../../shared/rpc.ts";
import type ElectrobunEvent from "./events/event.ts";
import * as PATHS from "./core/Paths.ts";
import * as Socket from "./core/Socket.ts";
import WGPU from "./webGPU.ts";
import webgpu from "./webgpuAdapter.ts";
import "./proc/wgpuTest.ts";
import type { DominionConfig } from "../../config/config.ts";
import { GlobalShortcut, Screen, Power, SystemAppearance, Secrets, Session, WGPUBridge } from "./proc/native.ts";
import type {
	Display,
	Rectangle,
	Point,
	Cookie,
	CookieFilter,
	StorageType,
	MenuItemConfig,
	ApplicationMenuItemConfig,
} from "./proc/native.ts";
import { BuildConfig, type BuildConfigType } from "./core/BuildConfig.ts";
import { Insights, type InsightsConfig, type InsightsProperties } from "./core/Insights.ts";
import { Installation } from "./core/Installation.ts";
import { launchAPI } from "./proc/native.ts";
import { type InstanceOptions, type LaunchEvent, type SecondInstance } from "./proc/launch.ts";
export type { WebviewDownloadEvent, WebviewDownloadHandler, DownloadStatus, DownloadSaveOptions } from "./proc/webviewDownloads.ts";
export type { WebviewResourceRequest, WebviewResourceResponse, WebviewResources } from "./proc/webviewResources.ts";
export type { WebviewPolicy, WebviewGrant, WebviewRequestContext, WebviewMethod } from "./proc/webviewPolicy.ts";
export type {
	WebviewPageSettings, WebviewOutputCapabilities, WebviewPrintOptions, WebviewPrintResult,
	WebviewPDFOptions, WebviewPNGOptions, WebviewExportResult,
} from "./proc/webviewOutput.ts";
export type { WebviewLifecycleEvent, WebviewLifecycleHandler, WebviewLifecycleState } from "./proc/webviewLifecycle.ts";
export type { ClipboardContent, ClipboardFormat, ClipboardReadResult, ClipboardStatus } from "./proc/clipboard.ts";
export type { NetworkRule, SessionNetworkOptions, NetworkStatus, NetworkSnapshotResult } from "./proc/sessionNetwork.ts";
export type { SecretResult, SecretStatus } from "./proc/secrets.ts";
export type { PowerEvent, PowerState, SleepInhibitorKind, SleepInhibitorResult } from "./proc/power.ts";
export type { SystemAppearanceSnapshot } from "./proc/systemAppearance.ts";
export { DesktopError, type WindowContentLimits } from "./proc/windowDisplay.ts";
export type { FileDragAction, FileDragResult, FileDropEvent, FileDropStatus } from "./proc/fileDrag.ts";
export type { SaveAsOptions, SaveAsResult } from "./proc/saveAs.ts";
export type { LifecycleStatus, LoginItemResult, LoginItemState } from "./proc/lifecycle.ts";
export { InstanceError, type InstanceOptions, type LaunchEvent, type SecondInstance } from "./proc/launch.ts";

// Electrobun runs parts of its own browser as "carrots" that talk to a host. There is no such host here, so these answer
// as Electrobun does in an ordinary app.
const noHost = (name: string) => new Error(`Carrots.${name}() is only available when running as a carrot inside Bunny Ears`);

export const Carrots = {
	async invoke<T = unknown>(_carrotId: string, _method: string, _params?: unknown, _options?: { windowId?: string }): Promise<T> { throw noHost("invoke"); },
	emit(_carrotId: string, _name: string, _payload?: unknown): void { throw noHost("emit"); },
	async list(): Promise<never[]> { throw noHost("list"); },
	async start(_carrotId: string): Promise<{ ok: boolean }> { throw noHost("start"); },
	async stop(_carrotId: string): Promise<{ ok: boolean }> { throw noHost("stop"); },
};

function onAppEvent(name: "launch", handler: (payload: LaunchEvent) => void): () => void;
function onAppEvent(name: "second-instance", handler: (payload: SecondInstance) => void): () => void;
function onAppEvent(name: "open-url", handler: (payload: { url: string }) => void): () => void;
function onAppEvent(name: string, handler: (payload: unknown) => void): () => void;
function onAppEvent(name: string, handler: (payload: any) => void) {
	const listener = (event: { data: unknown }) => handler(event.data);
	electobunEventEmmitter.on(name, listener);
	return () => { electobunEventEmmitter.off(name, listener); };
}

export const app = {
	/** Read this app profile's persisted install ID without enabling Insights or making a request.
	 * Suitable for a copy action in About, Help, or app settings. Returns null when
	 * the native core or local identity storage is unavailable.
	 */
	getInstallationId(): string | null {
		return Installation.getId();
	},
	on: onAppEvent,
	get launchEventsAvailable() { return launchAPI.available; },
	/** True for the primary, false after forwarding. Never exits automatically. */
	claimInstance(options: InstanceOptions): boolean { return launchAPI.claim(options); },
	releaseInstance(): void { launchAPI.release(); },
	getLoginItem: Utils.getLoginItem,
	setLoginItem: Utils.setLoginItem,
	relaunch: Utils.relaunch,
	quit() {
		Utils.quit();
	},
	get isPackaged() {
		return BuildConfig.getSync().isPackaged;
	},
	// What only a carrot has. See Carrots.
	isCarrotMode: false,
	manifest: null as Record<string, unknown> | null,
	currentDir: "",
	statePath: "",
	logsPath: "",
	authToken: null as string | null,
	channel: "",
	fetchAuthToken: async (): Promise<string | null> => null,
	setAuthToken: async (_token: string): Promise<void> => {},
	setDeviceToken: async (_token: string, _tokenId?: string): Promise<void> => {},
	getMachineInfo: async (): Promise<{ machineId: string; hostname: string; platform: string }> => ({ machineId: "", hostname: "", platform: "" }),
	updateCarrots: async (): Promise<void> => {},
	getWebBridgePort: async (): Promise<number | null> => null,
	openManager(): void {},
	openBunnyWindow(_payload?: { screenX?: number; screenY?: number }): void {},
	getWindowFrame: async (_windowId?: string): Promise<{ x: number; y: number; width: number; height: number } | null> => null,
};

// Named Exports
export {
	type RPCSchema,
	type RPCRequestOptions,
	type ElectrobunRPCSchema,
	type ElectrobunEvent,
	type DominionConfig,
	type DominionConfig as ElectrobunConfig,
	type BuildConfigType,
	type InsightsConfig,
	type InsightsProperties,
	type WindowOptionsType,
	type BrowserViewOptions,
	type BrowserViewCreatedHandler,
	type GpuWindowOptionsType,
	type WGPUViewOptions,
	type TrayOptions,
	type MessageBoxOptions,
	type MessageBoxResponse,
	type NotificationOptions,
	type MenuItemConfig,
	type ApplicationMenuItemConfig,
	type DockMenuClickedEvent,
	type Display,
	type Rectangle,
	type Point,
	type Cookie,
	type CookieFilter,
	type StorageType,
	type UpdateStatusType,
	type UpdateStatusEntry,
	type UpdateStatusDetails,
	createRPC,
	defineElectrobunRPC,
	BrowserWindow,
	WindowState,
	BrowserView,
	GpuWindow,
	WGPUView,
	NativeImage,
	Tray,
	Updater,
	Insights,
	Utils,
	Sidecar,
	SidecarError,
	ApplicationMenu,
	ContextMenu,
	Dock,
	PATHS,
	Socket,
	WGPU,
	webgpu,
	GlobalShortcut,
	Screen,
	Power,
	SystemAppearance,
	Secrets,
	Session,
	WGPUBridge,

	BuildConfig,
};

// Default Export
const Dominion = {
	app,
	BrowserWindow,
	WindowState,
	BrowserView,
	GpuWindow,
	WGPUView,
	NativeImage,
	Tray,
	Updater,
	Insights,
	Utils,
	Sidecar,
	SidecarError,
	ApplicationMenu,
	ContextMenu,
	Dock,
	GlobalShortcut,
	Screen,
	Power,
	SystemAppearance,
	Secrets,
	Session,
	WGPUBridge,

	BuildConfig,
	events: electobunEventEmmitter,
	PATHS,
	Socket,
	WGPU,
	webgpu,
};

export default Dominion;
