import { useState } from "react";

export function App() {
	const [count, setCount] = useState(0);
	return (
		<main className="grid min-h-screen place-content-center gap-4 text-center">
			<h1 className="text-3xl font-semibold">React and Tailwind</h1>
			<button className="rounded-md bg-sky-600 px-4 py-2 text-white hover:bg-sky-700" onClick={() => setCount(count + 1)}>Count: {count}</button>
		</main>
	);
}
