// The JavaScript half of the engine: modules, promises and function handles. `host(cell, op, args)` asks the runtime;
// the names below are kept because a program may change the globals.
(function (host, cell, evaluate, collect, raise, global) {
  "use strict";
  const { defineProperty, keys } = Object;
  const { apply } = Reflect;
  const { parse } = JSON;
  const { isArray } = Array;
  const { isView } = ArrayBuffer;
  const { then } = Promise.prototype;
  const settled = Promise.resolve();
  const $Error = Error, $TypeError = TypeError, $SyntaxError = SyntaxError, $String = String, $Promise = Promise, $Uint8Array = Uint8Array;
  const isError = $Error.isError ?? (v => v instanceof $Error);
  const { set: setBytes } = $Uint8Array.prototype;
  // A program may replace the getters of views, and give a view properties of its own.
  const getter = (proto, name) => Object.getOwnPropertyDescriptor(proto, name).get;
  const [viewBuffer, viewOffset, viewLength] = ["buffer", "byteOffset", "byteLength"].map(name => {
    const typed = getter(Object.getPrototypeOf($Uint8Array.prototype), name), data = getter(DataView.prototype, name);
    return v => { try { return apply(data, v, []); } catch { return apply(typed, v, []); } };
  });
  const $ArrayBuffer = ArrayBuffer, detached = getter($ArrayBuffer.prototype, "detached");
  const bytesOf = v => new $Uint8Array(viewBuffer(v), viewOffset(v), viewLength(v));
  const { trimEnd } = $String.prototype;

  const LOAD = 0x10000, RESOLVE = 0x10001, BUILTIN = 0x10002;
  const flag = bit => raise(cell, bit);
  const ask = (op, args) => host(cell, op, args);

  // ---- modules
  const native = {};
  const builtins = { __proto__: null, "cottontail:internal": { __proto__: null, native } };
  const stash = [];
  defineProperty(global, "__cottontail", { value: n => stash[n] });
  const keep = v => stash.push(v) - 1;

  /** The exports of a built-in module, which runs now if it has not. */
  function require(name) {
    const known = builtins[name];
    if (known) return known;
    const make = evaluate(ask(BUILTIN, [name]), name);
    const space = builtins[name] = { __proto__: null };
    let names = [];
    try {
      make(require, getters => {
        names = keys(getters);
        for (const n of names) defineProperty(space, n, { get: getters[n], enumerable: true, configurable: true });
      });
    } catch (e) {
      delete builtins[name];
      throw e;
    }
    for (const n of names) defineProperty(space, n, { value: space[n], enumerable: true });
    return space;
  }
  const load = url => import(url);
  const importer = base => async name => load(ask(RESOLVE, [base, $String(name)]));

  /** The module text for the loader. */
  function source(url) {
    const found = ask(LOAD, [url]), text = found[1];
    switch (found[0]) {
      case "json": return `export default __cottontail(${keep(parse(text))});`;
      case "builtin": {
        const space = require(text);
        return `export const {${keys(space).join(",")}} = __cottontail(${keep(space)});`;
      }
      case "env": return `export const {$imprt, $importmeta} = __cottontail(${keep({ $imprt: importer(text), $importmeta: found[2] })});`;
    }
    return text;
  }

  // ---- errors
  const uncaught = [], rejected = [];
  function describe(v) {
    let head = "", stack;
    try { head = $String(v); } catch {}
    if (!isError(v)) return ["Uncaught " + head, false];
    try { stack = v.stack ?? (v.sourceURL ? `${v.sourceURL}:${v.line}` : undefined); } catch {}
    if (typeof stack === "string") stack = apply(trimEnd, stack, []);
    return [stack ? `${head}\n${stack}` : head, true];
  }
  function makeError(name, message, code) {
    if (name === "null") return null;
    const e = name === "TypeError" ? new $TypeError(message) : new $Error(message);
    if (code) e.code = code;
    return e;
  }

  // ---- what the runtime hands over by number
  const runs = [], functions = { __proto__: null }, waiting = { __proto__: null };
  let nextFunction = 0;

  defineProperty(global, "queueMicrotask", {
    value: function queueMicrotask(f) {
      if (typeof f !== "function") throw new $TypeError("Callback must be a function");
      apply(then, settled, [() => { try { f(); } catch (e) { uncaught[uncaught.length] = e; flag(1); } }]);
    },
    writable: true, configurable: true, enumerable: true,
  });

  const commands = {
    __proto__: null,
    init(natives) {
      for (const [name, id] of natives) native[name] = { [name]: (...args) => host(cell, id, args) }[name];
    },
    builtin(name) { require(name); return runs.push({ state: "done" }) - 1; },
    /** Runs a module. What it fails with is also a rejection that nobody handles. */
    start(url) {
      const run = { state: "pending" };
      apply(then, load(url), [() => { run.state = "done"; }, e => { run.state = "failed"; run.error = e; rejected[rejected.length] = e; flag(2); }]);
      return runs.push(run) - 1;
    },
    /** The error of a module that never started to run, taken back from the rejections. */
    refused(id) {
      const { state, error } = runs[id];
      if (state !== "failed" || !(error instanceof $SyntaxError || error?.code === "ERR_MODULE_NOT_FOUND")) return;
      rejected.length = 0;
      return describe(error);
    },
    progress(id) { const { state, error } = runs[id]; return state === "failed" ? describe(error) : state; },
    uncaught() { return uncaught.length ? describe(uncaught.shift()) : null; },
    rejection() { const first = rejected[0], any = rejected.length; rejected.length = 0; return any ? describe(first) : null; },
    call(id, args) { functions[id](...args); },
    release(id) { delete functions[id]; },
    settle(id, ok, value) {
      const w = waiting[id];
      delete waiting[id];
      if (w) ok ? w.resolve(value) : w.reject(makeError(value[0], value[1], value[2]));
    },
    collect() { collect(); },
  };

  return [
    /** One command: `[true, result]` or `[false, text, is_error]`. */
    (name, args) => { try { return [true, commands[name](...args)]; } catch (e) { return [false, ...describe(e)]; } },
    /** An answer that is more than a value. */
    (answer, args) => {
      switch (answer[0]) {
        case "error": throw makeError(answer[1], answer[2], answer[3]);
        case "filled": {
          const target = args[0], bytes = answer[1];
          const view = isView(target) ? bytesOf(target) : new $Uint8Array(target);
          apply(setBytes, view, [bytes.length > view.length ? bytes.subarray(0, view.length) : bytes]);
          return target;
        }
        case "module": {
          // The loader has no namespace to give yet. This stands for it where it is awaited or returned.
          const space = load(answer[1]);
          return { promise: apply(then, space, [() => {}]), namespace: { __proto__: null, then: (ok, no) => apply(then, space, [ok, no]) } };
        }
        case "require": return require(answer[1]);
        case "collect": collect(); return;
      }
    },
    f => { functions[++nextFunction] = f; return nextFunction; },
    /** The promise with this number, or the function. */
    (later, id) => later ? new $Promise((resolve, reject) => { waiting[id] = { resolve, reject }; }) : functions[id],
    /** What to copy of an object: a view's bytes, none for an empty buffer, or its keys and values in turn. */
    o => {
      if (isView(o)) return bytesOf(o);
      if (o instanceof $ArrayBuffer) {
        if (apply(detached, o, [])) throw new $TypeError("ArrayBuffer is detached");
        return new $Uint8Array(0);
      }
      const out = [];
      for (const k of keys(o)) out.push(k, o[k]);
      return out;
    },
    source,
    (_promise, reason) => { rejected[rejected.length] = reason; flag(2); },
  ];
})
