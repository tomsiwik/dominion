import { Electroview } from "dominion/view";
import type { KitchenRPC } from "../shared/rpc.ts";

const rpc = Electroview.defineRPC<KitchenRPC>({ maxRequestTime: 120_000, handlers: { requests: { add: ({ a, b }) => a + b }, messages: {} } });
new Electroview({ rpc });

const list = document.querySelector<HTMLUListElement>("#tests")!;
for (const { id, area, name, steps } of await rpc.request.list({})) {
	const item = document.createElement("li");
	const text = document.createElement("p");
	text.textContent = `${area}: ${name}. ${steps}`;
	const button = document.createElement("button");
	button.textContent = "Run";
	const output = document.createElement("output");
	button.addEventListener("click", async () => {
		button.disabled = true;
		output.className = "";
		output.textContent = "Running";
		const result = await rpc.request.run({ id });
		output.className = result.ok ? "" : "bad";
		output.textContent = result.text;
		button.disabled = false;
	});
	item.append(text, button, output);
	list.append(item);
}
