/** The one internal module the launcher adds to the runtime. Only proc/core.ts may import it. */
declare module "dominion:core" {
	export function call(name: string, args?: object): any;
	export function bytes(name: string, args: object, data?: Uint8Array): Uint8Array;
	export function onEvent(handler: (event: { type: string }) => void): void;
}
