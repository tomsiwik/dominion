// WHATWG Streams (default/non-byte subset): ReadableStream, WritableStream,
// TransformStream, queuing strategies and TextEncoderStream/TextDecoderStream.
// Not implemented: BYOB readers and byte-stream controllers.
import { TextEncoder, TextDecoder } from "cottontail:_encoding";
import { DOMException, AbortController } from "cottontail:_events";

const kInternal = Symbol("internal");

export class CountQueuingStrategy {
  constructor({ highWaterMark }) { this.highWaterMark = highWaterMark; }
  size() { return 1; }
}
export class ByteLengthQueuingStrategy {
  constructor({ highWaterMark }) { this.highWaterMark = highWaterMark; }
  size(chunk) { return chunk.byteLength; }
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const settledQuietly = p => { p.catch(() => {}); return p; };

/** The state after `event`, by `table`. A pair that the table does not have changes nothing. */
const step = (table, state, event) => table[state][event] ?? state;

// The one read that the two branches of a tee share. "again": it is under way, and a branch has asked for more meanwhile,
// so another follows it. Without that state a branch that asks twice during one read waits for the other branch to ask.
const TEE = {
  idle: { pull: "reading" },
  reading: { pull: "again", chunk: "idle", end: "ended" },
  again: { chunk: "reading", end: "ended" },
  ended: {},
};
/** A branch of a tee that was not cancelled. */
const OPEN = Symbol("open");

// Where a pipe stands, as one value: { name }, with what belongs to the state.
//   piping
//   shut                the destination was closed by another, and the source is at its end: only that end is still to see
//   closing             the source has ended, and the pipe closes the destination
//   stopped { reason }  it is given up
//   done
const PIPING = { name: "piping" }, PIPE_SHUT = { name: "shut" }, PIPE_CLOSING = { name: "closing" }, PIPE_DONE = { name: "done" };
/** The state after `event`. A pair that is not here changes nothing: the first reason to stop stays, and an abort that
 *  comes while the destination closes is too late, since everything is written by then. */
function pipeAfter(state, event) {
  switch (`${state.name} ${event.type}`) {
    case "piping shut": return event.ended ? PIPE_SHUT : { name: "stopped", reason: event.reason };
    case "piping close": return PIPE_CLOSING;
    case "piping abort": case "shut abort": case "piping fail": case "shut fail": case "closing fail":
      return { name: "stopped", reason: event.reason };
    case "piping end": case "shut end": case "closing end": case "stopped end": return PIPE_DONE;
    default: return state;
  }
}

// ---------------------------------------------------------------- readable

export class ReadableStreamDefaultController {
  #stream;
  constructor(key, stream) {
    if (key !== kInternal) throw new TypeError("Illegal constructor");
    this.#stream = stream;
  }
  get desiredSize() { return this.#stream._desiredSize(); }
  enqueue(chunk) { this.#stream._enqueue(chunk); }
  close() { this.#stream._closeRequest(); }
  error(e) { this.#stream._error(e); }
}

// Where a ReadableStream stands, as one value: { name }, with what belongs to the state.
//   readable
//   draining           the source has closed it, and chunks still wait to be read
//   closed
//   errored { error }
const READABLE = { name: "readable" }, DRAINING = { name: "draining" }, ENDED = { name: "closed" };
/** The state after `event`. A pair that is not here changes nothing: what has closed or failed stays so. */
function readableAfter(state, event) {
  switch (`${state.name} ${event.type}`) {
    case "readable close": return event.waiting ? DRAINING : ENDED;
    case "draining drained": case "readable cancel": case "draining cancel": return ENDED;
    case "readable error": case "draining error": return { name: "errored", error: event.error };
    default: return state;
  }
}
// Whether the source is being asked for more. "again": it is, and more was wanted meanwhile, so that it is asked once more
// when it has answered. Before its start is over it is not asked at all.
const PULL = {
  starting: { started: "idle" },
  idle: { pull: "pulling" },
  pulling: { pull: "again", pulled: "idle" },
  again: { pulled: "idle" },
};

export class ReadableStream {
  #source; #controller; #strategySize; #hwm;
  #state = READABLE; #queue = []; #queueSize = 0;
  #pull = "starting";
  #reader = null; #disturbed = false;

  constructor(source = {}, strategy = {}) {
    if (source.type === "bytes") {
      // Accept byte sources but treat them as default streams of Uint8Array.
    }
    this.#source = source;
    this.#hwm = strategy.highWaterMark ?? 1;
    this.#strategySize = strategy.size ?? (() => 1);
    this.#controller = new ReadableStreamDefaultController(kInternal, this);
    let start;
    try { start = source.start?.(this.#controller); }
    catch (e) { this._error(e); start = undefined; }
    Promise.resolve(start).then(() => { this.#pull = step(PULL, this.#pull, "started"); this.#pullIfNeeded(); }, e => this._error(e));
  }

  static from(iterable) {
    const it = iterable[Symbol.asyncIterator]?.() ?? iterable[Symbol.iterator]();
    return new ReadableStream({
      async pull(c) {
        const { value, done } = await it.next();
        if (done) c.close(); else c.enqueue(value);
      },
      async cancel(reason) { await it.return?.(reason); },
    }, { highWaterMark: 0 });
  }

  get locked() { return this.#reader !== null; }

  // -- controller internals
  _desiredSize() {
    if (this.#state.name === "errored") return null;
    if (this.#state.name === "closed") return 0;
    return this.#hwm - this.#queueSize;
  }
  _enqueue(chunk) {
    if (this.#state.name !== "readable") throw new TypeError("Cannot enqueue: stream is closed");
    const reader = this.#reader;
    if (reader && reader._hasPendingRead()) {
      reader._fulfill({ value: chunk, done: false });
    } else {
      let size = 1;
      try { size = this.#strategySize(chunk); } catch (e) { this._error(e); throw e; }
      this.#queue.push(chunk);
      this.#queueSize += size;
    }
    this.#pullIfNeeded();
  }
  _closeRequest() {
    if (this.#state.name !== "readable") throw new TypeError("Stream is already closing");
    this.#move({ type: "close", waiting: this.#queue.length > 0 });
  }
  _error(e) {
    if (!this.#move({ type: "error", error: e })) return;
    this.#queue = [];
    this.#queueSize = 0;
    this.#reader?._errored(e);
  }
  /** Takes the step, and tells the reader when that was the end. False: the step does not belong to the state. */
  #move(event) {
    const was = this.#state;
    this.#state = readableAfter(was, event);
    if (this.#state === ENDED && was !== ENDED) this.#reader?._closed();
    return this.#state !== was;
  }
  #pullIfNeeded() {
    if (this.#state.name !== "readable") return;
    const wanted = (this.#reader && this.#reader._hasPendingRead()) || this._desiredSize() > 0;
    if (!wanted || typeof this.#source.pull !== "function") return;
    const was = this.#pull;
    this.#pull = step(PULL, was, "pull");
    if (was !== "idle") return;
    let result;
    try { result = this.#source.pull(this.#controller); }
    catch (e) { this._error(e); return; }
    Promise.resolve(result).then(() => {
      const again = this.#pull === "again";
      this.#pull = step(PULL, this.#pull, "pulled");
      if (again) this.#pullIfNeeded();
    }, e => this._error(e));
  }

  // -- reader internals
  _attach(reader) {
    if (this.#reader) throw new TypeError("ReadableStream is locked");
    this.#reader = reader;
    if (this.#state.name === "closed") reader._closed();
    else if (this.#state.name === "errored") reader._errored(this.#state.error);
  }
  _detach() { this.#reader = null; }
  _read() {
    this.#disturbed = true;
    if (this.#queue.length) {
      const chunk = this.#queue.shift();
      try { this.#queueSize -= this.#strategySize(chunk); } catch { this.#queueSize = Math.max(0, this.#queueSize - 1); }
      if (this.#queue.length === 0) this.#move({ type: "drained" });
      this.#pullIfNeeded();
      return Promise.resolve({ value: chunk, done: false });
    }
    if (this.#state.name === "closed") return Promise.resolve({ value: undefined, done: true });
    if (this.#state.name === "errored") return Promise.reject(this.#state.error);
    const p = this.#reader._pending();
    this.#pullIfNeeded();
    return p;
  }
  _cancel(reason) {
    this.#disturbed = true;
    if (this.#state.name === "closed") return Promise.resolve();
    if (this.#state.name === "errored") return Promise.reject(this.#state.error);
    this.#queue = [];
    this.#queueSize = 0;
    this.#move({ type: "cancel" });
    try { return Promise.resolve(this.#source.cancel?.(reason)).then(() => undefined); }
    catch (e) { return Promise.reject(e); }
  }
  get _disturbed() { return this.#disturbed; }

  // -- public API
  getReader(options = {}) {
    if (options.mode === "byob") throw new TypeError("BYOB readers are not supported");
    return new ReadableStreamDefaultReader(this);
  }
  cancel(reason) {
    if (this.locked) return Promise.reject(new TypeError("Cannot cancel a locked stream"));
    return this._cancel(reason);
  }
  tee() {
    const reader = this.getReader();
    let read = "idle";
    const controllers = [];
    // What each branch was cancelled with, once it was.
    const reasons = [OPEN, OPEN];
    const run = async () => {
      let result;
      try { result = await reader.read(); }
      catch (e) { read = step(TEE, read, "end"); for (const c of controllers) c.error(e); return; }
      if (result.done) { read = step(TEE, read, "end"); for (const c of controllers) { try { c.close(); } catch {} } return; }
      for (const c of controllers) { try { c.enqueue(result.value); } catch {} }
      read = step(TEE, read, "chunk");
      if (read === "reading") run();
    };
    const pull = () => {
      const was = read;
      read = step(TEE, read, "pull");
      if (was === "idle") run();
    };
    const branch = i => new ReadableStream({
      start(c) { controllers[i] = c; },
      pull,
      cancel(reason) { reasons[i] = reason; if (!reasons.includes(OPEN)) return reader.cancel(reasons); },
    });
    return [branch(0), branch(1)];
  }
  async pipeTo(dest, { preventClose = false, preventAbort = false, preventCancel = false, signal } = {}) {
    const reader = this.getReader();
    let writer;
    try { writer = dest.getWriter(); }
    catch (err) { reader.releaseLock(); throw err; }
    const waits = new Set();
    let state = PIPING;
    /** Takes the step. What the pipe waits for fails when that stops it. */
    const move = event => {
      const was = state;
      state = pipeAfter(was, event);
      if (state === was || state.name !== "stopped") return;
      for (const pending of waits) pending.reject(state.reason);
      waits.clear();
    };
    const onAbort = () => move({ type: "abort", reason: signal.reason === undefined ? new DOMException("Aborted", "AbortError") : signal.reason });
    // Observe destination failure even while the source has no data. A single
    // subscription avoids retaining one closed-promise reaction per chunk.
    writer.closed.then(
      () => move({ type: "shut", ended: this.#state.name === "closed", reason: new TypeError("Destination closed before the source finished") }),
      reason => move({ type: "fail", reason }));
    const wait = promise => {
      const pending = deferred();
      if (state.name === "stopped") pending.reject(state.reason); else waits.add(pending);
      Promise.resolve(promise).then(value => {
        waits.delete(pending);
        pending.resolve(value);
      }, err => {
        waits.delete(pending);
        pending.reject(err);
      });
      return pending.promise;
    };
    if (signal?.aborted) onAbort(); else signal?.addEventListener("abort", onAbort, { once: true });
    try {
      if (state.name === "stopped") throw state.reason;
      while (true) {
        const { value, done } = await wait(reader.read());
        if (done) break;
        await wait(writer.ready);
        await wait(writer.write(value));
      }
      if (!preventClose && state === PIPING) {
        move({ type: "close" });
        await wait(writer.close());
      }
    } catch (err) {
      // Whatever comes while the two ends are told is too late.
      move({ type: "fail", reason: err });
      const cleanup = [];
      if (!preventAbort) cleanup.push(writer.abort(err).catch(() => {}));
      if (!preventCancel) cleanup.push(reader.cancel(err).catch(() => {}));
      await Promise.all(cleanup);
      throw err;
    } finally {
      move({ type: "end" });
      signal?.removeEventListener("abort", onAbort);
      reader.releaseLock();
      writer.releaseLock();
    }
  }
  pipeThrough({ writable, readable }, options) {
    settledQuietly(this.pipeTo(writable, options));
    return readable;
  }
  // A hand-written iterator rather than an async generator: `return()` must
  // release the lock synchronously, because QuickJS does not wait for an async
  // generator's `finally` when a for-await loop exits early.
  values({ preventCancel = false } = {}) {
    const reader = this.getReader();
    let done = false;
    const finish = () => { if (!done) { done = true; reader.releaseLock(); } };
    return {
      next: async () => {
        if (done) return { value: undefined, done: true };
        try {
          const result = await reader.read();
          if (result.done) finish();
          return result;
        } catch (e) { finish(); throw e; }
      },
      return: async value => {
        if (!done) {
          const cancel = preventCancel ? null : reader.cancel(value);
          finish();
          if (cancel) await cancel.catch(() => {});
        }
        return { value, done: true };
      },
      [Symbol.asyncIterator]() { return this; },
    };
  }
  [Symbol.asyncIterator](options) { return this.values(options); }
}

export class ReadableStreamDefaultReader {
  #stream; #pending = []; #closed = deferred();
  constructor(stream) {
    if (!(stream instanceof ReadableStream)) throw new TypeError("Expected a ReadableStream");
    this.#stream = stream;
    settledQuietly(this.#closed.promise);
    stream._attach(this);
  }
  get closed() { return this.#closed.promise; }
  read() {
    if (!this.#stream) return Promise.reject(new TypeError("Reader has been released"));
    return this.#stream._read();
  }
  cancel(reason) {
    if (!this.#stream) return Promise.reject(new TypeError("Reader has been released"));
    return this.#stream._cancel(reason);
  }
  releaseLock() {
    if (!this.#stream) return;
    const err = new TypeError("Reader was released");
    for (const p of this.#pending.splice(0)) p.reject(err);
    this.#closed.reject(err);
    this.#closed = deferred();
    settledQuietly(this.#closed.promise);
    this.#closed.reject(err);
    this.#stream._detach();
    this.#stream = null;
  }
  _hasPendingRead() { return this.#pending.length > 0; }
  _pending() { const d = deferred(); this.#pending.push(d); return d.promise; }
  _fulfill(result) { this.#pending.shift().resolve(result); }
  _closed() {
    for (const p of this.#pending.splice(0)) p.resolve({ value: undefined, done: true });
    this.#closed.resolve();
  }
  _errored(e) {
    for (const p of this.#pending.splice(0)) p.reject(e);
    this.#closed.reject(e);
  }
}

// ---------------------------------------------------------------- writable

export class WritableStreamDefaultController {
  #stream; #abort = new AbortController();
  constructor(key, stream) {
    if (key !== kInternal) throw new TypeError("Illegal constructor");
    this.#stream = stream;
  }
  get signal() { return this.#abort.signal; }
  error(e) { this.#stream._error(e); }
  _abort(reason) { this.#abort.abort(reason); }
}

// Where a WritableStream stands, as one value: { name }, with what belongs to the state.
//   writable
//   closing                   a close was asked for: it waits behind the writes, or it runs
//   erroring { error, done }  an abort was asked for: the sink is told when it is at rest, and then `done` settles
//   errored { error }
//   closed
const WRITABLE = { name: "writable" }, CLOSING = { name: "closing" }, CLOSED = { name: "closed" };
/** The state after `event`. A pair that is not here changes nothing: what has closed or failed stays so, and an error
 *  during an abort does not take the place of the abort's reason. */
function writableAfter(state, event) {
  switch (`${state.name} ${event.type}`) {
    case "writable close": return CLOSING;
    case "writable abort": case "closing abort": return { name: "erroring", error: event.error, done: event.done };
    case "writable error": case "closing error": return { name: "errored", error: event.error };
    case "erroring settled": return { name: "errored", error: state.error };
    // A close that ran when the abort came has won.
    case "closing closed": case "erroring closed": return CLOSED;
    default: return state;
  }
}

export class WritableStream {
  #sink; #controller; #state = WRITABLE;
  #tail; #pendingCount = 0; #hwm; #writer = null; #readyWaiters = [];
  #closed = deferred();

  constructor(sink = {}, strategy = {}) {
    this.#sink = sink;
    this.#hwm = strategy.highWaterMark ?? 1;
    this.#controller = new WritableStreamDefaultController(kInternal, this);
    settledQuietly(this.#closed.promise);
    this.#tail = Promise.resolve().then(() => sink.start?.(this.#controller)).catch(e => { this._error(e); });
  }
  get locked() { return this.#writer !== null; }
  getWriter() {
    if (this.#writer) throw new TypeError("WritableStream is locked");
    this.#writer = new WritableStreamDefaultWriter(kInternal, this);
    return this.#writer;
  }
  abort(reason) {
    if (this.locked) return Promise.reject(new TypeError("Cannot abort a locked stream"));
    return this._abort(reason);
  }
  close() {
    if (this.locked) return Promise.reject(new TypeError("Cannot close a locked stream"));
    return this._close();
  }

  /** The stream has failed, or is about to: its error is `this.#state.error`. */
  #failed() { return this.#state.name === "errored" || this.#state.name === "erroring"; }
  _error(e) {
    const was = this.#state;
    this.#state = writableAfter(was, { type: "error", error: e });
    if (this.#state === was) return;
    this.#closed.reject(e);
    this.#flushReady();
  }
  _desiredSize() {
    if (this.#failed()) return null;
    if (this.#state.name === "closed") return 0;
    return this.#hwm - this.#pendingCount;
  }
  _ready() {
    if (this.#failed()) return Promise.reject(this.#state.error);
    if (this._desiredSize() > 0 || this.#state.name !== "writable") return Promise.resolve();
    const d = deferred();
    this.#readyWaiters.push(d);
    return d.promise;
  }
  #flushReady() {
    if (this._desiredSize() <= 0 && this.#state.name === "writable") return;
    for (const d of this.#readyWaiters.splice(0)) {
      if (this.#failed()) d.reject(this.#state.error); else d.resolve();
    }
  }
  _write(chunk) {
    if (this.#state.name !== "writable") {
      return Promise.reject(this.#failed() ? this.#state.error : new TypeError("Cannot write to a closing or closed stream"));
    }
    this.#pendingCount++;
    const run = async () => {
      try {
        if (this.#failed()) throw this.#state.error;
        await this.#sink.write?.(chunk, this.#controller);
        // An abort that came meanwhile has waited for this write, and does not undo it.
        if (this.#state.name === "errored") throw this.#state.error;
      }
      catch (e) { this._error(e); throw e; }
      finally { this.#pendingCount--; this.#flushReady(); }
    };
    const p = this.#tail.then(run);
    this.#tail = p.catch(() => {});
    return p;
  }
  _close() {
    if (this.#state.name !== "writable") return Promise.reject(this.#failed() ? this.#state.error : new TypeError("Stream is already closing or closed"));
    this.#state = writableAfter(this.#state, { type: "close" });
    this.#flushReady();
    const p = this.#tail.then(async () => {
      try {
        if (this.#failed()) throw this.#state.error;
        await this.#sink.close?.();
        if (this.#state.name === "errored") throw this.#state.error;
        this.#state = writableAfter(this.#state, { type: "closed" });
        this.#closed.resolve();
        this.#flushReady();
      } catch (err) { this._error(err); throw err; }
    });
    this.#tail = p.catch(() => {});
    return p;
  }
  _abort(reason) {
    const was = this.#state;
    if (was.name === "erroring") return was.done;
    const told = deferred();
    this.#state = writableAfter(was, { type: "abort", error: reason, done: told.promise });
    if (this.#state === was) return Promise.resolve();
    this.#controller._abort(reason);
    this.#flushReady();
    // The sink is told when it is at rest: what it does now ends first, and what waited behind that does not start.
    this.#tail = this.#tail.then(() => {
      this.#state = writableAfter(this.#state, { type: "settled" });
      if (this.#state.name !== "errored") return told.resolve();
      this.#closed.reject(reason);
      this.#flushReady();
      try { Promise.resolve(this.#sink.abort?.(reason)).then(() => told.resolve(), told.reject); }
      catch (err) { told.reject(err); }
    });
    return told.promise;
  }
  _closedPromise() { return this.#closed.promise; }
  _release() { this.#writer = null; }
}

export class WritableStreamDefaultWriter {
  #stream;
  #closed = deferred();
  #readyWaiters = new Set();
  #releaseError;
  constructor(key, stream) {
    if (key instanceof WritableStream) return key.getWriter();
    if (key !== kInternal) throw new TypeError("Illegal constructor");
    this.#stream = stream;
    settledQuietly(this.#closed.promise);
    stream._closedPromise().then(this.#closed.resolve, this.#closed.reject);
  }
  get #s() { if (!this.#stream) throw new TypeError("Writer has been released"); return this.#stream; }
  get desiredSize() { return this.#s._desiredSize(); }
  get ready() {
    if (!this.#stream) return Promise.reject(this.#releaseError);
    const ready = deferred();
    // Looking at it is not a promise to wait for it: nobody may be there when the writer lets go.
    settledQuietly(ready.promise);
    this.#readyWaiters.add(ready);
    this.#stream._ready().then(value => {
      this.#readyWaiters.delete(ready);
      ready.resolve(value);
    }, err => {
      this.#readyWaiters.delete(ready);
      ready.reject(err);
    });
    return ready.promise;
  }
  get closed() { return this.#closed.promise; }
  write(chunk) { return this.#s._write(chunk); }
  close() { return this.#s._close(); }
  abort(reason) { return this.#s._abort(reason); }
  releaseLock() {
    if (!this.#stream) return;
    const err = new TypeError("Writer was released");
    this.#releaseError = err;
    for (const waiter of this.#readyWaiters) waiter.reject(err);
    this.#readyWaiters.clear();
    this.#closed.reject(err);
    this.#closed = deferred();
    settledQuietly(this.#closed.promise);
    this.#closed.reject(err);
    this.#stream._release();
    this.#stream = null;
  }
}

// ---------------------------------------------------------------- transform

// Where a TransformStream stands, as one value: { name }, with what belongs to the state.
//   open
//   flushing              the writable side closes, and `flush` runs
//   closed                both sides have ended well
//   terminated { error }  the readable side was ended early, and the writable side fails with `error`
//   failed { error }      both sides fail with `error`
const TRANSFORMING = { name: "open" }, FLUSHING = { name: "flushing" }, TRANSFORMED = { name: "closed" };
/** The state after `event`. A pair that is not here changes nothing: what has ended or failed stays so. */
function transformAfter(state, event) {
  switch (`${state.name} ${event.type}`) {
    case "open flush": return FLUSHING;
    case "flushing flushed": return TRANSFORMED;
    case "open error": case "flushing error": return { name: "failed", error: event.error };
    case "open terminate": return { name: "terminated", error: event.error };
    // The writable side closes already: that close goes on, and ends well.
    case "flushing terminate": return TRANSFORMED;
    default: return state;
  }
}

export class TransformStream {
  constructor(transformer = {}, writableStrategy = {}, readableStrategy = {}) {
    let readableController;
    let backpressure = true;
    let pressureChanged = deferred();
    let state = TRANSFORMING;
    /** Takes the step. False: it does not belong to the state. */
    const move = event => {
      const was = state;
      state = transformAfter(was, event);
      return state !== was;
    };
    const started = deferred();
    const setBackpressure = value => {
      if (backpressure === value) return;
      pressureChanged.resolve();
      pressureChanged = deferred();
      backpressure = value;
    };
    const error = reason => {
      if (!move({ type: "error", error: reason })) return;
      readableController.error(reason);
      this.writable._error(reason);
      setBackpressure(false);
    };
    this.readable = new ReadableStream({
      start(c) { readableController = c; return started.promise; },
      pull() {
        setBackpressure(false);
        return pressureChanged.promise;
      },
      cancel: reason => {
        error(reason);
        return transformer.cancel?.(reason);
      },
    }, { highWaterMark: readableStrategy.highWaterMark ?? 0, size: readableStrategy.size });
    const controller = {
      enqueue(chunk) {
        try { readableController.enqueue(chunk); }
        catch (err) { error(err); throw err; }
        if (readableController.desiredSize <= 0) setBackpressure(true);
      },
      error,
      terminate: () => {
        if (!move({ type: "terminate", error: new TypeError("TransformStream was terminated") })) return;
        readableController.close();
        if (state.name === "terminated") this.writable._error(state.error);
        setBackpressure(false);
      },
      get desiredSize() { return readableController.desiredSize; },
    };
    this.writable = new WritableStream({
      // An abort waits for the write that is under way, and that one may wait for a reader: the signal ends it at once.
      start: c => { c.signal.addEventListener("abort", () => error(c.signal.reason), { once: true }); return started.promise; },
      async write(chunk) {
        if (backpressure) await pressureChanged.promise;
        if (state !== TRANSFORMING) throw state.error;
        try {
          if (transformer.transform) await transformer.transform(chunk, controller);
          else controller.enqueue(chunk);
        } catch (err) { error(err); throw err; }
      },
      async close() {
        move({ type: "flush" });
        try {
          await transformer.flush?.(controller);
          if (state.name === "failed" || state.name === "terminated") throw state.error;
          // A terminate inside `flush` has closed the readable side already.
          if (state === FLUSHING) readableController.close();
          move({ type: "flushed" });
          setBackpressure(false);
        } catch (err) { error(err); throw err; }
      },
      abort: error,
    }, writableStrategy);
    try {
      Promise.resolve(transformer.start?.(controller)).then(started.resolve, err => {
        error(err);
        started.reject(err);
      });
    } catch (err) { error(err); started.reject(err); }
  }
}

export class TextEncoderStream extends TransformStream {
  constructor() {
    const encoder = new TextEncoder();
    let pending = "";
    super({
      transform(chunk, c) {
        let text = pending + String(chunk);
        pending = "";
        const last = text.charCodeAt(text.length - 1);
        if (last >= 0xd800 && last <= 0xdbff) {
          pending = text.slice(-1);
          text = text.slice(0, -1);
        }
        const bytes = encoder.encode(text);
        if (bytes.length) c.enqueue(bytes);
      },
      flush(c) { if (pending) c.enqueue(encoder.encode(pending)); },
    });
  }
  get encoding() { return "utf-8"; }
}

export class TextDecoderStream extends TransformStream {
  constructor(label = "utf-8", options = {}) {
    const decoder = new TextDecoder(label, options);
    super({
      transform(chunk, c) { const s = decoder.decode(chunk, { stream: true }); if (s) c.enqueue(s); },
      flush(c) { const s = decoder.decode(); if (s) c.enqueue(s); },
    });
  }
  get encoding() { return "utf-8"; }
}

// ---------------------------------------------------------------- byte helpers

function concat(chunks, total) {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
}

export async function readAllBytes(stream) {
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    const bytes = chunk instanceof Uint8Array ? chunk : typeof chunk === "string" ? new TextEncoder().encode(chunk) : new Uint8Array(chunk);
    chunks.push(bytes);
    total += bytes.length;
  }
  return concat(chunks, total);
}

/**
 * A ReadableStream of Uint8Array chunks with convenience readers. Used for
 * stdin, subprocess output and sockets. `read` resolves to a chunk or null
 * at end of stream; nothing is read until a consumer asks.
 */
export class ByteStream extends ReadableStream {
  constructor(read, cancel) {
    super({
      async pull(c) {
        const chunk = await read();
        if (chunk === null) c.close(); else c.enqueue(chunk);
      },
      cancel,
    }, { highWaterMark: 0 });
  }
  bytes() { return readAllBytes(this); }
  async text() { return new TextDecoder().decode(await this.bytes()); }
  async json() { return JSON.parse(await this.text()); }
  /** Async iterator of lines (without "\n" / "\r\n"). */
  lines() {
    const chunks = this.values();
    const decoder = new TextDecoder();
    let buffered = "", ended = false;
    return {
      async next() {
        while (true) {
          const nl = buffered.indexOf("\n");
          if (nl >= 0) {
            const line = buffered.slice(0, nl).replace(/\r$/, "");
            buffered = buffered.slice(nl + 1);
            return { value: line, done: false };
          }
          if (ended) {
            if (!buffered) return { value: undefined, done: true };
            const rest = buffered;
            buffered = "";
            return { value: rest, done: false };
          }
          const { value, done } = await chunks.next();
          if (done) { ended = true; buffered += decoder.decode(); }
          else buffered += decoder.decode(value, { stream: true });
        }
      },
      return(value) { ended = true; buffered = ""; return chunks.return(value); },
      [Symbol.asyncIterator]() { return this; },
    };
  }
}

/** A WritableStream of bytes/strings with `write()` / `end()` shortcuts. */
export class ByteSink extends WritableStream {
  #writer = null;
  constructor(write, close, abort) {
    const encoder = new TextEncoder();
    super({
      // An abort waits for the write that is under way, and the other side may never take that one. So the handle is
      // closed at once, through the signal: that ends the write.
      start: c => { if (abort) c.signal.addEventListener("abort", () => abort(c.signal.reason), { once: true }); },
      write: chunk => write(typeof chunk === "string" ? encoder.encode(chunk) : chunk),
      close,
    });
  }
  #ended = null;
  #w() { return (this.#writer ??= this.getWriter()); }
  /** Writes a chunk; resolves once it has been handed to the OS. */
  write(chunk) { return this.#w().write(chunk); }
  /** Closes after pending writes. Idempotent. */
  end() { return (this.#ended ??= this.#w().close()); }
}
