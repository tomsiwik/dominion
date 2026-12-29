import { createRootRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import styles from "../styles.css?url";

export const Route = createRootRoute({
	head: () => ({ meta: [{ charSet: "utf-8" }, { title: "TanStack Start" }], links: [{ rel: "stylesheet", href: styles }] }),
	component: () => (
		<html lang="en">
			<head><HeadContent /></head>
			<body>
				<header><Link to="/">Home</Link><Link to="/about">About</Link></header>
				<Outlet />
				<Scripts />
			</body>
		</html>
	),
});
