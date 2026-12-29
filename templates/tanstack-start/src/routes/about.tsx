import { createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";

// A server function. Its body runs in the app's main process, also when the page calls it.
const where = createServerFn({ method: "GET" }).handler(async () => ({
	place: typeof document === "undefined" ? "the main process" : "the page",
	time: new Date().toISOString(),
}));

export const Route = createFileRoute("/about")({
	loader: () => where(),
	component: About,
});

function About() {
	const { place, time } = Route.useLoaderData();
	return <main><h1>About</h1><p id="where">Answered by {place} at {time}.</p><Link to="/">Back</Link></main>;
}
