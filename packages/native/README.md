# @dominion/native

Calls Objective-C and C from TypeScript, in the main process on macOS.

```ts
import { cfn, objc } from '@dominion/native'

objc.NSProcessInfo.processInfo().operatingSystemVersionString()
cfn('getpid', 'i')()
```

In a window or a worker `available` is false, and every call throws `ERR_NATIVE_UNAVAILABLE`.

How to write a feature with it: [docs/NATIVE.md](../../docs/NATIVE.md#add-a-native-feature). The native half is `package/src/ui-core/bridge`.

`node tests/run.ts [host]` tests it in the real program, without a window. Without a host it builds one with `blood`.
