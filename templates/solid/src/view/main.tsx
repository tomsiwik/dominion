import { createSignal } from "solid-js";
import { render } from "solid-js/web";

function App() {
	const [count, setCount] = createSignal(0);
	return (
		<>
			<h1>Solid</h1>
			<button onClick={() => setCount(count() + 1)}>Count: {count()}</button>
		</>
	);
}

render(() => <App />, document.getElementById("app")!);
