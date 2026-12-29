// The life of a tag that stands for a native view: <dominion-webview>, <electrobun-wgpu>, <electrobun-ui>.
// One value says where the tag is, and `tagStep` is the only place it changes.

export type TagLife<View, Navigation = never> =
	/** Not in the page, and no native view. */
	| { at: "detached" }
	/** In the page. The view is asked for on the next frame, when the tag has its place. */
	| { at: "waiting" }
	/** Core is making the view. `pending` is the latest navigation asked for since: the request has the older ones. */
	| { at: "creating"; pending: Navigation | null }
	/** The tag left the page before core answered. The view is removed as soon as its id is known. */
	| { at: "leaving" }
	| { at: "live"; view: View }
	/** Core refused. Only leaving the page and coming back asks again. */
	| { at: "failed" };

export type TagEvent<View, Navigation = never> =
	| { on: "connect" }
	| { on: "frame" }
	| { on: "navigate"; navigation: Navigation }
	| { on: "created"; view: View }
	| { on: "failed" }
	| { on: "disconnect" };

/** Every legal step. Any other pair returns the same value, so `next === was` means nothing happened. */
export function tagStep<View, Navigation = never>(
	was: TagLife<View, Navigation>,
	event: TagEvent<View, Navigation>,
): TagLife<View, Navigation> {
	switch (was.at) {
		case "detached":
			if (event.on === "connect") return { at: "waiting" };
			return was;
		case "waiting":
			if (event.on === "frame") return { at: "creating", pending: null };
			if (event.on === "disconnect") return { at: "detached" };
			return was;
		case "creating":
			if (event.on === "navigate") return { at: "creating", pending: event.navigation };
			if (event.on === "created") return { at: "live", view: event.view };
			if (event.on === "failed") return { at: "failed" };
			if (event.on === "disconnect") return { at: "leaving" };
			return was;
		case "leaving":
			// Back in the page before core answered: the view on its way is the tag's again.
			if (event.on === "connect") return { at: "creating", pending: null };
			if (event.on === "created" || event.on === "failed") return { at: "detached" };
			return was;
		case "live":
			if (event.on === "disconnect") return { at: "detached" };
			return was;
		case "failed":
			if (event.on === "disconnect") return { at: "detached" };
			return was;
	}
}
