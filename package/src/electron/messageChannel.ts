import { complete } from "./base.ts";
import { decode, snapshot, type Wire } from "./clone.ts";
import EventEmitter from "./events.ts";

/**
 * Who has a side of a channel. It is on its way to a port, held by one that hasn't started, or its messages flow to one.
 * `last` once the other side has ended: 'close' follows the messages that wait. After 'close' it is over.
 */
export type Hold<P = MessagePortMain> = { at: "moving"; last: boolean } | { at: "held"; port: P; last: boolean } | { at: "flowing"; port: P; last: boolean } | { at: "over" };
export type HoldEvent<P = MessagePortMain> = { type: "take"; port: P } | { type: "start" } | { type: "give" } | { type: "cut" } | { type: "end" };
/** Every legal step. Any other pair changes nothing. */
export function holdAfter<P>(hold: Hold<P>, event: HoldEvent<P>): Hold<P> {
	if (hold.at === "over") return hold;
	switch (event.type) {
		case "take": return hold.at === "moving" ? { at: "held", port: event.port, last: hold.last } : hold;
		case "start": return hold.at === "held" ? { ...hold, at: "flowing" } : hold;
		// A port that is transferred has to be started again by who gets it.
		case "give": return hold.at === "moving" ? hold : { at: "moving", last: hold.last };
		case "cut": return hold.last ? hold : { ...hold, last: true };
		// On its way there is nobody to tell: the port that takes it hears the end.
		case "end": return hold.at === "moving" ? hold : { at: "over" };
	}
}

/** One side of a channel. A port that is transferred gives its side to a new port. */
interface Side { hold: Hold; other?: Side; waiting: { message: Wire; sides: Side[] }[] }
const side = (): Side => ({ hold: { at: "moving", last: false }, waiting: [] });
const last = (s: Side): boolean => s.hold.at !== "over" && s.hold.last;
/** The side of the port that is being made. */
let making: Side | undefined;
let make: (s: Side) => MessagePortMain;
let take: (p: MessagePortMain) => Side | undefined;

/** Hands over what waits, one message a turn, and then the end of the other side. */
function deliver(s: Side): void {
	setTimeout(() => {
		if (s.hold.at !== "flowing") return;
		const next = s.waiting.shift();
		if (next) {
			s.hold.port.emit("message", { data: decode(next.message), ports: next.sides.map((x) => make(x)) });
			if (s.waiting.length || last(s)) deliver(s);
		} else if (last(s)) end(s);
	}, 0);
}
function end(s: Side): void {
	const was = s.hold;
	s.hold = holdAfter(was, { type: "end" });
	if (was !== s.hold && (was.at === "held" || was.at === "flowing")) was.port.emit("close");
}

/** For a side that nobody will hold again: its messages go, with the ports in them, and the other side hears the end. */
function shut(s: Side): void {
	for (const { sides } of s.waiting.splice(0)) for (const x of sides) shut(x);
	const { other } = s;
	s.other = undefined;
	if (!other) return;
	other.other = undefined;
	other.hold = holdAfter(other.hold, { type: "cut" });
	if (other.waiting.length && other.hold.at === "flowing") deliver(other);
	else if (!other.waiting.length) setTimeout(() => end(other), 0);
}

/** Works between code of the main process. A port can't go to a page or a utility process yet. */
export class MessagePortMain extends EventEmitter {
	#side: Side | undefined;
	constructor() { super(); if (!making) throw new TypeError("Illegal constructor"); this.#side = making; making.hold = holdAfter(making.hold, { type: "take", port: this }); }
	static {
		make = (s) => { making = s; try { return new MessagePortMain(); } finally { making = undefined; } };
		take = (p) => { const s = p.#side; p.#side = undefined; if (s) s.hold = holdAfter(s.hold, { type: "give" }); return s; };
	}
	postMessage(message: any, transfer: MessagePortMain[] = []): void {
		if (!Array.isArray(transfer) || transfer.some((p) => !(p instanceof MessagePortMain))) throw new TypeError("Port at index 0 is not a valid port");
		if (new Set(transfer).size !== transfer.length) throw new Error("A port can only be transferred once");
		if (transfer.includes(this)) throw new Error("Port at index 0 contains the source port");
		if (transfer.some((p) => !p.#side || p.#side.hold.at === "over" || p.#side.hold.last)) throw new Error("A port that is closed or was transferred can't be transferred");
		const wire = snapshot(message), to = this.#side?.other;
		const sides = transfer.map((p) => take(p)!);
		// Nobody will get the ports, so they are closed: their other sides must not wait for ever.
		if (!to || to.hold.at === "over" || to.hold.last) return void sides.forEach(shut);
		to.waiting.push({ message: wire, sides });
		deliver(to);
	}
	/** Messages wait until this is called. */
	start(): void {
		const s = this.#side;
		if (!s || s.hold.at !== "held") return;
		s.hold = holdAfter(s.hold, { type: "start" });
		if (s.waiting.length || last(s)) deliver(s);
	}
	/** Both sides hear 'close', the other one after the messages that were sent before. */
	close(): void {
		const s = this.#side;
		if (!s) return;
		this.#side = undefined;
		shut(s);
		setTimeout(() => end(s), 0);
	}
}
complete(MessagePortMain, "MessagePortMain", ["message", "close"], true);

export class MessageChannelMain {
	readonly port1: MessagePortMain;
	readonly port2: MessagePortMain;
	constructor() {
		const a = side(), b = side();
		a.other = b;
		b.other = a;
		this.port1 = make(a);
		this.port2 = make(b);
	}
}
complete(MessageChannelMain, "MessageChannelMain", [], true);
