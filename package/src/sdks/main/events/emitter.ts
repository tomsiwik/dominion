// The part of Node's EventEmitter that the SDK and its users need. Cottontail has no node:events.
type Listener = (...args: any[]) => void;
type Name = string | symbol;

export class EventEmitter {
	#listeners = new Map<Name, Listener[]>();
	#limit = 10;

	#add(name: Name, listener: Listener): this {
		if (typeof listener !== "function") throw new TypeError("The listener must be a function");
		// Before it is added, as in Node.
		if (this.#listeners.has("newListener")) this.emit("newListener", name, (listener as any).listener ?? listener);
		this.#listeners.set(name, [...(this.#listeners.get(name) ?? []), listener]);
		return this;
	}

	#once(name: Name, listener: Listener): Listener {
		if (typeof listener !== "function") throw new TypeError("The listener must be a function");
		const emitter = this;
		let done = false;
		const wrapper = function (this: unknown, ...args: any[]) {
			if (done) return;
			done = true;
			emitter.off(name, wrapper);
			listener.apply(this, args);
		};
		return Object.assign(wrapper, { listener });
	}

	on(name: Name, listener: Listener): this { return this.#add(name, listener); }
	addListener(name: Name, listener: Listener): this { return this.on(name, listener); }
	/** Through `on` like every other way to listen, so a subclass that overrides `on` sees it. Then the listener moves to the front. */
	prependListener(name: Name, listener: Listener): this {
		this.on(name, listener);
		const list = this.#listeners.get(name);
		// Not there when the subclass refused it.
		if (list && list.length > 1 && list.at(-1) === listener) this.#listeners.set(name, [listener, ...list.slice(0, -1)]);
		return this;
	}
	prependOnceListener(name: Name, listener: Listener): this { return this.prependListener(name, this.#once(name, listener)); }
	once(name: Name, listener: Listener): this { return this.on(name, this.#once(name, listener)); }

	/** Removes the newest registration of this listener. */
	off(name: Name, listener: Listener): this {
		if (typeof listener !== "function") throw new TypeError("The listener must be a function");
		const list = this.#listeners.get(name) ?? [];
		const at = list.findLastIndex((l) => l === listener || (l as any).listener === listener);
		if (at < 0) return this;
		if (list.length === 1) this.#listeners.delete(name);
		else this.#listeners.set(name, list.toSpliced(at, 1));
		if (this.#listeners.has("removeListener")) this.emit("removeListener", name, (list[at] as any).listener ?? list[at]);
		return this;
	}
	removeListener(name: Name, listener: Listener): this { return this.off(name, listener); }

	removeAllListeners(name?: Name): this {
		if (!this.#listeners.has("removeListener")) {
			if (name === undefined) this.#listeners.clear();
			else this.#listeners.delete(name);
		} else if (name === undefined) {
			for (const event of this.eventNames()) if (event !== "removeListener") this.removeAllListeners(event);
			this.removeAllListeners("removeListener");
			this.#listeners.clear();
		} else {
			const list = this.#listeners.get(name);
			if (list) for (let i = list.length - 1; i >= 0; i--) this.off(name, list[i]!);
		}
		return this;
	}

	/** Listeners added or removed while it runs count from the next event. */
	emit(name: Name, ...args: any[]): boolean {
		const list = this.#listeners.get(name);
		if (!list) {
			if (name === "error") throw args[0] instanceof Error ? args[0] : new Error(`Unhandled error event: ${String(args[0])}`);
			return false;
		}
		for (const listener of list) listener.apply(this, args);
		return true;
	}

	listenerCount(name: Name, listener?: Listener): number {
		const list = this.#listeners.get(name);
		if (!list) return 0;
		if (listener === undefined) return list.length;
		let count = 0;
		for (const candidate of list) if (candidate === listener || (candidate as any).listener === listener) count++;
		return count;
	}
	listeners(name: Name): Listener[] { return this.rawListeners(name).map((l) => (l as any).listener ?? l); }
	/** With the wrappers that `once` makes. */
	rawListeners(name: Name): Listener[] { return [...(this.#listeners.get(name) ?? [])]; }
	eventNames(): Name[] { return [...this.#listeners.keys()]; }
	// A warning threshold, never a limit on registration. Cottontail has no process.emitWarning.
	getMaxListeners(): number { return this.#limit; }
	setMaxListeners(n: number): this {
		if (typeof n !== "number") throw new TypeError("The listener limit must be a number");
		if (!(n >= 0)) throw new RangeError("The listener limit must be non-negative");
		this.#limit = n;
		return this;
	}
}
