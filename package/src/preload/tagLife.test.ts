import { expect, test } from "../sdks/main/__tests__/expect.ts";
import { tagStep, type TagEvent, type TagLife } from "./tagLife.ts";

type Life = TagLife<number, string>;
type Event = TagEvent<number, string>;

const states: Life[] = [
	{ at: "detached" }, { at: "waiting" }, { at: "creating", pending: null }, { at: "creating", pending: "old" },
	{ at: "leaving" }, { at: "live", view: 4 }, { at: "failed" },
];
const events: Event[] = [
	{ on: "connect" }, { on: "frame" }, { on: "navigate", navigation: "new" }, { on: "created", view: 9 },
	{ on: "failed" }, { on: "disconnect" },
];
const show = (life: Life) => life.at === "creating" ? `creating(${life.pending})` : life.at === "live" ? `live(${life.view})` : life.at;

test("a tag goes from one named state to the next, and nowhere else", () => {
	const legal: string[] = [];
	for (const was of states) for (const event of events) {
		const next = tagStep(was, event);
		if (next !== was) legal.push(`${show(was)} ${event.on} -> ${show(next)}`);
	}
	expect(legal).toEqual([
		"detached connect -> waiting",
		"waiting frame -> creating(null)",
		"waiting disconnect -> detached",
		"creating(null) navigate -> creating(new)",
		"creating(null) created -> live(9)",
		"creating(null) failed -> failed",
		"creating(null) disconnect -> leaving",
		"creating(old) navigate -> creating(new)",
		"creating(old) created -> live(9)",
		"creating(old) failed -> failed",
		"creating(old) disconnect -> leaving",
		"leaving connect -> creating(null)",
		"leaving created -> detached",
		"leaving failed -> detached",
		"live(4) disconnect -> detached",
		"failed disconnect -> detached",
	]);
});
