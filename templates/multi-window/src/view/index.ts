import { Electroview } from "dominion/view";
import type { MainWindowRPC } from "../shared/rpc.ts";

const label = document.querySelector<HTMLElement>("#count")!;
const show = (count: number) => { label.textContent = count === 0 ? "No open notes" : `Open notes: ${count}`; };

const rpc = Electroview.defineRPC<MainWindowRPC>({ handlers: { requests: {}, messages: { noteClosed: ({ count }) => show(count) } } });
new Electroview({ rpc });

document.querySelector("form")!.addEventListener("submit", async (event) => {
	event.preventDefault();
	const text = String(new FormData(event.currentTarget as HTMLFormElement).get("text"));
	show((await rpc.request.openNote({ text })).count);
});
