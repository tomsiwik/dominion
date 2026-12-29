// The shape of dominion.config.ts. The names follow Electrobun's BuildConfig (MIT, see package/NOTICE.md).
//
//     import type { DominionConfig } from "dominion/config";
//     export default { app: { name: "My App", identifier: "com.example.my-app", version: "1.0.0" } } satisfies DominionConfig;
//
// `dominion config` prints what the command line tool reads from it.

export type PlistValue = string | number | boolean | PlistValue[] | { [key: string]: PlistValue };

export interface FileAssociation {
	name: string;
	/** Without the dot. */
	ext: string[];
	role?: "Editor" | "Viewer" | "Shell" | "None";
	/** An existing type, such as "net.daringfireball.markdown". */
	uti?: string;
	/** An .icns file. */
	icon?: string;
}

export interface View {
	/** The folder with the view's index.html, and its vite.config if it has one. */
	root: string;
	/** For a framework that writes its own folder, such as TanStack Start: that folder, inside `root`. */
	output?: string;
	/** The page in `output` to open, if it isn't index.html. */
	index?: string;
	/**
	 * For a framework that renders on a server, or has server functions: the file of its build that answers requests, inside
	 * `root`. Its default export has `fetch(request)`. It runs in the main process, and the view's pages are at app://NAME/.
	 */
	server?: string;
}

export interface SidecarConfig {
	/** The program, or a folder with it. It's copied into the app. */
	source: string;
	/** The program's path inside `source`, when that is a folder. */
	executable?: string;
	/** Whether the app may pass arguments. Off by default. */
	allowArgs?: boolean;
	/** The variables the app may set. The sidecar gets no others. */
	env?: string[];
}

export interface DominionConfig {
	app: {
		name: string;
		/** Reverse domain name, such as "com.example.my-app". */
		identifier: string;
		/** Semantic version. Updates only go to a later one. */
		version: string;
		description?: string;
		/** Without "://". */
		urlSchemes?: string[];
		fileAssociations?: FileAssociation[];
	};
	build?: {
		/** The main process. Default: src/main/index.ts */
		main?: string;
		/** Folders with an index.html, by the name used in views://NAME/. Default: { main: "src/view" } */
		views?: Record<string, string | View>;
		/** Files to add, from the project to Resources/app. */
		copy?: Record<string, string>;
		/** "quickjs" (default) needs no special rights. "javascriptcore" compiles while it runs, so the app gets the allow-jit entitlement. */
		engine?: "quickjs" | "javascriptcore";
		sidecars?: Record<string, SidecarConfig>;
		mac?: {
			/** An .icns file or an .iconset folder. */
			icon?: string;
			minimumSystemVersion?: string;
			/** Extra entitlements. */
			entitlements?: Record<string, boolean | string | string[]>;
			/** Extra Info.plist texts, such as NSMicrophoneUsageDescription. */
			infoPlist?: Record<string, PlistValue>;
		};
	};
	runtime?: {
		/** Default: true */
		exitOnLastWindowClosed?: boolean;
	};
	release?: {
		/** Any static file host with the files of `dominion release`. */
		baseUrl?: string;
		/** What `dominion keygen` printed. The app only accepts updates signed with its other half. */
		publicKey?: string;
	};
	/** Off without your own server. Everyone who has the app can read these. */
	insights?: { appId: string; apiUrl: string; enabled?: boolean };
}

export const defineConfig = (config: DominionConfig): DominionConfig => config;
