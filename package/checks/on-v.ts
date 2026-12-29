// The rule for a check that shows a window: on AeroSpace workspace V within a second, or hidden again.
import { existsSync, readTextSync, removeSync } from "cottontail:fs";

/** Call it right after showing the window. Answers its title in AeroSpace's list, or undefined, and then `hide` has run. */
export async function onV(moved: string, hide: () => void): Promise<string | undefined> {
	const end = Date.now() + 1000;
	// The script writes the file when AeroSpace lists the window on V. The first one can be from a list made before the window was shown.
	for (let i = 0; i < 2; i++) {
		if (existsSync(moved)) removeSync(moved);
		while (!existsSync(moved)) {
			if (Date.now() > end) { hide(); return; }
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
	}
	return readTextSync(moved).trim();
}
