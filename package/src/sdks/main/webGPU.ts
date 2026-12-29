// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
// Electrobun loads Dawn here and lists its C functions. Dominion draws with Metal and has no such library, so this answers what Electrobun answers
// when Dawn isn't bundled. Use the webgpu export instead.
export const native = {
	available: false,
	path: null as string | null,
	symbols: {} as Record<string, never>,
	close: () => {},
};

const WGPU = {
	native,
};

export default WGPU;
