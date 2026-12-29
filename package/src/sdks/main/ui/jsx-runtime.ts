// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// JSX runtime for the native UI: the warren DOM renderer drives the native
// document, so set `"jsxImportSource": "dominion/main/ui"`.
export { jsx, jsxs, Fragment, Show, For, Switch, Match } from "../../../browser/ui/dom.ts";
export type { JSX } from "../../../browser/ui/jsx-runtime.ts";
