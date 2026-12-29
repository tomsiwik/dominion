# Differences from upstream

What this port does otherwise than Cottontail `c69ff4c` on purpose.

## Timers

Upstream's `addTimer` waits at least 1 ms. Here a one-shot timer under 1 ms fires on the next turn of the loop, as in browsers. macOS often signs with RSA in less than 1 ms, and upstream's own test "RSA operations keep timers live" expects a `setTimeout(0)` to fire before the signature is there. With the 1 ms wait that test failed in 51 of 150 runs.

The 1 ms stays in two cases:

- For `setInterval`.
- For a timer that a timer callback sets, so that `function f() { setTimeout(f, 0) }` cannot use up a core or keep I/O waiting. The callback's promise jobs count as part of it. What runs after I/O that the callback started does not: that loop waits for its I/O.

Tests: `tests-dominion/timers.test.js`.

## RSA

- Private operations of keys with primes use macOS's Security framework, with the key only in memory. Keys without primes, and keys macOS refuses, use our own arithmetic. Paddings and verification are ours.
- Import refuses malformed and inconsistent keys that upstream accepts: see `tests-dominion/hostile-keys.test.js`.

## States that are one value

Lifecycles that were several flags are each one state with one transition function. Where that showed a fault, the behaviour changed:

- `ReadableStream.tee`: two reads on one branch are both answered, and cancelling both branches cancels the source with both reasons, as an array.
- `WritableStream`: an abort waits for the write or close that is under way, and a close under way wins.
- `WebSocket`: a close frame with a payload of one byte, or with a code that may not be sent (1005, 1006, below 1000), is a protocol error.
- A body: `text()` on a locked body fails without using it up, a body that was read gives no fresh stream, and a `null` body is never `bodyUsed`.
- `TextDecoder`: a fatal error forgets what was carried over.
- HTTP: a connection that fails between two reads fails the next read instead of leaving it waiting. A deflate body in several pieces is inflated when it is whole. A connection that waits for its next request hears when the server closes it.
- The event loop: timers that are always due no longer keep files and sockets waiting.
- A child process whose status can't be taken reports `code: null`, not 0.
- `TransformStream`: a `terminate()` inside `flush` ends the readable side, and the close that is under way succeeds. Test: "transform: a terminate inside flush ..." in `tests-dominion/streams.test.js`.
- `pipeTo`: an abort that comes while the destination closes is too late, and the pipe ends well. A destination that fails then still fails it. Test: "pipe: an abort that comes while the destination closes ..." in `tests-dominion/streams.test.js`.
- A global that loads its module when first used stays what a script made of it with `Object.defineProperty` or `delete`. Test: `tests-dominion/globals.test.js`.
- A native promise gets one result: a second one, or one for a number that nobody has, is dropped. Test: "a promise is settled once ..." in `src/runtime/state_tests.blood`.
- A job for another thread starts when a result is back, without waiting for that thread to end. Tests: "a job waits for a free place ..." in `src/runtime/state_tests.blood`, `tests-dominion/jobs.test.js`.

Tests: `tests-dominion/{streams,websocket,body,encoding,http,socket,timers,globals,jobs}.test.js`, `src/runtime/{http,state,net,process}_tests.blood`.
