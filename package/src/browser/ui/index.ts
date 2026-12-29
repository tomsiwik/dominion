// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// Warren for the browser — the DOM renderer. Same reactivity core and JSX
// semantics as dominion/main/ui, rendered into real DOM nodes inside a
// webview (or any web page).

export {
	batch,
	cleanup,
	createRoot,
	inert,
	isLive,
	live,
	memo,
	readMaybe,
	setDevMode,
	signal,
	store,
	type Accessor,
	type MaybeAccessor,
	type LiveBinding,
	type Reactive,
	type Setter,
	type StoreSetter,
} from "../../shared/warren/reactive.ts";
export { isUIElement } from "../../shared/warren/jsx.ts";
export type {
	ForProps,
	MatchProps,
	ShowProps,
	SwitchProps,
	UIChild,
	UIElement,
} from "../../shared/warren/jsx.ts";
export {
	For,
	Fragment,
	Match,
	Portal,
	Show,
	Switch,
	currentParent,
	jsx,
	jsxs,
	mountChild,
	render,
} from "./dom.ts";
export type { DomProps, JSX } from "./jsx-runtime.ts";
