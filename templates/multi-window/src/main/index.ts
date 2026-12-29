import { BrowserView, BrowserWindow } from "dominion/main";
import type { MainWindowRPC, NoteRPC } from "../shared/rpc.ts";

const notes = new Set<number>();

const rpc = BrowserView.defineRPC<MainWindowRPC>({
	handlers: { requests: { openNote: ({ text }) => { openNote(text); return { count: notes.size }; } }, messages: {} },
});

new BrowserWindow({ title: "Multi Window", url: "views://main/index.html", frame: { x: 100, y: 100, width: 560, height: 360 }, rpc });

function openNote(text: string) {
	const step = notes.size * 30;
	const note = new BrowserWindow({
		title: "Note",
		url: "views://note/index.html",
		frame: { x: 700 + step, y: 140 + step, width: 360, height: 240 },
		rpc: BrowserView.defineRPC<NoteRPC>({ handlers: { requests: { getText: () => ({ text }) }, messages: {} } }),
	});
	notes.add(note.id);
	note.on("close", () => { notes.delete(note.id); rpc.send.noteClosed({ count: notes.size }); });
}
