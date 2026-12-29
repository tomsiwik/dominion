import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
	component: () => (
		<main>
			<img src="/vessel.svg" alt="Vessel" />
			<h1>TanStack Start</h1>
			<p>This page was rendered in the app's main process. Edit <code>src/routes/index.tsx</code> to change it.</p>
			<Link to="/about">Call a server function</Link>
		</main>
	),
});
