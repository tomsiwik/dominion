// For the views that name a `server` in dominion.config. The app's build calls these two before the app's own main script
// runs, so the app doesn't wire anything. The pages of such a view are at app://NAME/.
// `app` first: until it has loaded, nothing knows that the app is not ready yet.
import "./app.ts";
import { protocol } from "./protocol.ts";
import { serve, type FetchServer } from "../sdks/main/entries/server.ts";

/**
 * Makes app:// a scheme for pages. It is called first of all: a scheme can be named only until the app is ready, and that
 * comes soon after the first script has run, maybe before a server's own script has loaded all of its parts.
 */
export function claimViews(): void {
	protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
}

/** Gives each view's requests to its server. */
export function serveViews(servers: Record<string, FetchServer>): void {
	const handlers = new Map(Object.entries(servers).map(([view, server]) => [view, serve(server, { view })]));
	protocol.handle("app", (request) => handlers.get(new URL(request.url).host)?.(request) ?? new Response("No view of this name has a server.", { status: 404 }));
}
