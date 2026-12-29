// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
export { BrowserView } from "../core/BrowserView.ts";
export type { BrowserViewOptions } from "../core/BrowserView.ts";
export type {
	WebviewPageSettings, WebviewOutputCapabilities, WebviewPrintOptions, WebviewPrintResult,
	WebviewPDFOptions, WebviewPNGOptions, WebviewExportResult,
} from "../proc/webviewOutput.ts";
export type { WebviewLifecycleEvent, WebviewLifecycleHandler, WebviewLifecycleState } from "../proc/webviewLifecycle.ts";
export type { WebviewDownloadEvent, WebviewDownloadHandler, DownloadStatus, DownloadSaveOptions } from "../proc/webviewDownloads.ts";
export type { WebviewResourceRequest, WebviewResourceResponse, WebviewResources } from "../proc/webviewResources.ts";
export type { WebviewPolicy, WebviewGrant, WebviewRequestContext, WebviewMethod } from "../proc/webviewPolicy.ts";
export { DesktopError } from "../proc/windowDisplay.ts";
