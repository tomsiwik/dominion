import { Electroview } from "dominion/view";
import type { NoteRPC } from "../shared/rpc.ts";

const rpc = Electroview.defineRPC<NoteRPC>({ handlers: { requests: {}, messages: {} } });
new Electroview({ rpc });
document.querySelector<HTMLElement>("#text")!.textContent = (await rpc.request.getText({})).text;
