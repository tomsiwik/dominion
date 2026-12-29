/** Throws for something of Electron's that Dominion can't do. `api` is its name in Electron's documentation. */
export function unsupported(api: string, why = ""): never {
	throw Object.assign(new Error(`${api} isn't supported by Dominion${why && `: ${why}`}`), { code: "ERR_DOMINION_NOT_IMPLEMENTED" });
}

/** Throws for the first of `names` that `options` has a value for. */
export function refuseOptions(api: string, options: object, names: readonly string[]): void {
	for (const name of names) if ((options as any)[name] !== undefined) unsupported(`${api}: the option '${name}'`);
}

/** Properties that nothing in Dominion knows. Reading one throws. They aren't enumerable, so the object can still be copied and printed. */
export function unknownFields<T extends object>(target: T, api: string, names: readonly string[]): T {
	for (const name of names) Object.defineProperty(target, name, { configurable: true, enumerable: false, get: () => unsupported(`${api}.${name}`) });
	return target;
}
