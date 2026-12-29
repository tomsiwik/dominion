// The life of a window's wrapper, BrowserWindow or GpuWindow: one value, changed only by `windowLifeStep`.

/** "creating" until the window and its first view are there, "created" while it is open, "closed" from then on. */
export type WindowLife = "creating" | "created" | "closed";
/** "ready": the constructor is through. "failed": it threw, and the window was rolled back. "close": core closed it. */
export type WindowLifeEvent = "ready" | "failed" | "close";

/** Every legal step. Any other pair changes nothing: a closed window stays closed. */
export function windowLifeStep(was: WindowLife, event: WindowLifeEvent): WindowLife {
	if (was === "creating" && event === "ready") return "created";
	if (was === "creating" && event === "failed") return "closed";
	if (was === "created" && event === "close") return "closed";
	return was;
}
