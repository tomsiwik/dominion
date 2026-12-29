// The page's socket to the host, as one value. `hostLinkStep` is the only place it changes.

export type HostLink =
	/** No socket: the host gave no port, or no token. Everything goes through the native bridge. */
	| "none"
	/** The socket is being opened. Messages wait for it. */
	| "connecting"
	| "open"
	/** The socket reported an error. A message from the host shows that it works again. */
	| "faulted"
	| "closed";
export type HostLinkEvent = "connect" | "open" | "message" | "error" | "close";

/** Every legal step. Any other pair changes nothing. */
export function hostLinkStep(was: HostLink, event: HostLinkEvent): HostLink {
	switch (was) {
		case "none":
		case "closed":
			return event === "connect" ? "connecting" : was;
		case "connecting":
		case "faulted":
			if (event === "open" || event === "message") return "open";
			if (event === "error") return "faulted";
			if (event === "close") return "closed";
			return was;
		case "open":
			if (event === "error") return "faulted";
			if (event === "close") return "closed";
			return was;
	}
}
