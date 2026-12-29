// Ported from Electrobun (https://github.com/blackboardsh/electrobun), MIT License. See package/NOTICE.md.
import { CoreError, type Status } from "../proc/core.ts";
import { sidecarNative, type SidecarExit } from "../proc/sidecar.ts";

export type { SidecarExit } from "../proc/sidecar.ts";
export type SidecarOptions = { args?: readonly string[]; env?: Readonly<Record<string, string>> };
export type SidecarStatus = Status;

/** The message never has the sidecar's arguments or variables. */
export class SidecarError extends Error {
	readonly status: SidecarStatus;
	constructor(status: SidecarStatus) {
		super(`Sidecar operation failed (${status})`);
		this.name = "SidecarError";
		this.status = status;
	}
}

function run<T>(work: () => T): T {
	try { return work(); }
	catch (error) { throw error instanceof CoreError ? new SidecarError(error.status) : error; }
}

function checkBuffer(bytes: Uint8Array): void {
	if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new SidecarError("invalid_argument");
}

/** A running helper program that dominion.config declares. */
export class Sidecar {
	#id: number;

	/** Starts a declared sidecar. It gets only the variables given here, none of the app's own. */
	static start(name: string, { args, env }: SidecarOptions = {}): Sidecar {
		return new Sidecar(run(() => sidecarNative.start(name, { args, env })));
	}

	private constructor(id: number) { this.#id = id; }

	get #handle(): number {
		if (!this.#id) throw new SidecarError("invalid_handle");
		return this.#id;
	}

	/** Fills `destination`. Returns null when there is nothing yet, and 0 at the end. */
	read(output: "stdout" | "stderr", destination: Uint8Array): number | null {
		checkBuffer(destination);
		if (output !== "stdout" && output !== "stderr") throw new SidecarError("invalid_argument");
		const data = run(() => sidecarNative.read(this.#handle, output === "stdout" ? 1 : 2, destination.length));
		if (data === null) return null;
		if (data === "closed") return 0;
		destination.set(data);
		return data.length;
	}

	/** Returns how many bytes were taken, which may be fewer than given. Null means: try again later. */
	write(bytes: Uint8Array): number | null {
		checkBuffer(bytes);
		const taken = run(() => sidecarNative.write(this.#handle, bytes));
		if (taken === "closed") throw new SidecarError("closed");
		return taken;
	}

	closeInput(): void { run(() => sidecarNative.closeInput(this.#handle)); }

	/** How it ended, or null while it runs. A timeout blocks the app for that long, so read both outputs meanwhile. */
	wait(timeoutMs = 0): SidecarExit | null {
		if (!Number.isInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 0xffffffff) throw new SidecarError("invalid_argument");
		try { return run(() => sidecarNative.wait(this.#handle, timeoutMs)); }
		catch (error) {
			if (error instanceof SidecarError && error.status === "would_block") return null;
			throw error;
		}
	}

	/** Ends the program. Call release() too. */
	cancel(): void { run(() => sidecarNative.cancel(this.#handle)); }

	/** Forgets the sidecar, and ends it if it still runs. */
	release(): void {
		if (!this.#id) return;
		const id = this.#id;
		this.#id = 0;
		run(() => sidecarNative.release(id));
	}
}
