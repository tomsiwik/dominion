// node:stream is not here. Frameworks import it for the case that React renders to Node's streams; the app's build
// gives them React's renderer for web streams instead, so these classes are named and never made.
const absent = (name: string) => class {
	constructor() { throw new Error(`node:stream's ${name} is not available in a Dominion app. Use ReadableStream.`); }
};

export const PassThrough = absent("PassThrough");
export const Readable = absent("Readable");
export const Writable = absent("Writable");
export const Transform = absent("Transform");

export default { PassThrough, Readable, Writable, Transform };
