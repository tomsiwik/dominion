// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
export type WebviewTagNavigation =
	| { kind: "url"; value: string }
	| { kind: "html"; value: string };
