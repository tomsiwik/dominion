const modifiers: Record<string, string> = {
	command: "Command", cmd: "Command", commandorcontrol: "Command", cmdorctrl: "Command", super: "Command", meta: "Command",
	control: "Control", ctrl: "Control", alt: "Alt", option: "Alt", altgr: "Alt", shift: "Shift",
};
const order = ["Command", "Control", "Alt", "Shift"];
const same = "space tab return enter escape esc backspace delete up down left right home end pageup pagedown plus".split(" ");
for (let i = 1; i <= 20; i++) same.push(`f${i}`);
/** Keys of Electron's that core knows by another name. */
const others: Record<string, string> = { "+": "plus", numadd: "plus", numdec: ".", nummult: "*", numdiv: "/", numsub: "-", enter: "return", esc: "escape" };
for (let i = 0; i < 10; i++) others[`num${i}`] = String(i);

/** One spelling for each combination, as core reads it: `Command+Shift+k`. Undefined when it isn't an accelerator, which Electron ignores too. */
export function accelerator(text: string): string | undefined {
	// The key itself may be a plus: "Cmd++" or "Cmd+Plus"
	const parts = text.replace(/(^|\+)\+$/, "$1Plus").split("+").map((p) => p.trim().toLowerCase());
	const held = new Set<string>();
	let key = "";
	for (const p of parts) {
		if (Object.hasOwn(modifiers, p)) held.add(modifiers[p]!);
		else if (key || !p) return;
		else if (Object.hasOwn(others, p)) key = others[p]!;
		else if (same.includes(p) || (p.length === 1 && p > " ")) key = p;
		else return;
	}
	if (!key) return;
	// Core gives a menu key without modifiers Command, unless there is one it doesn't know.
	return [...(held.size ? order.filter((m) => held.has(m)) : ["None"]), key].join("+");
}
