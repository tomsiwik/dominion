# @dominion/canvas

The canvas classes that pages see. The native half is `crates/dominion-gfx`.

- `@dominion/canvas`: `install(globalThis)` adds canvas 2D (CoreGraphics and CoreText), WebGL 1 and 2 (the system's OpenGL 4.1 core profile), OffscreenCanvas and ImageBitmap.
- `@dominion/canvas/webgpu`: `installWebGPU(globalThis)` adds WebGPU on Metal. The JavaScript is only in apps that import it. Its native part, about 37 KB, is in every host.

## State

No page has drawn through these classes yet, and nothing has been compared with Chromium. The native functions have been called on their own, see below.

| Checked | Result |
| --- | --- |
| Native code, clang `-Wall -Wextra` | no warnings |
| `crates/dominion-gfx` in a Blood 0.0.25 program | builds, links, exits 0. It passes no JavaScript context |
| Package, `tsc --strict` | no errors |
| WGSL to Metal, 5 entry points (3 of a feature test, 2 of zerolang's ocean) | Metal compiles all |
| WGSL to Metal, one compute shader run on the GPU | 45 of 45 values as WGSL defines them, struct layouts included |
| Indexes out of bounds, one compute shader on the GPU, indexes from 20 to 2^31-1 and their negatives | the last element each time. No byte outside of a binding changed; without the clamping many did |
| Integer division, remainder and shifts, `a[f()] += 1` calling `f` once, on the GPU | 272 checks, 0 wrong |
| Texel coordinates, layers and levels out of range, on the GPU | 134 checks for each of 4 indexes, 0 wrong |
| Vertex buffers that are too short, 11 formats, on the GPU | 522 checks for each of 5 starts, 0 wrong. Reads outside give zeros |
| Copies, writes, draws and dispatches out of range, JavaScript with a stand-in for the native part | 100 checks, 0 wrong |
| `__dominion.gfx` called from C with bad arguments: other windows' and freed objects, sizes, streams that end early, ranges, random calls. Address and undefined behavior sanitizers | 23 cases and random runs, no error |
| GLSL ES to desktop GLSL | two small shaders read by eye, not compiled |

Not run: canvas 2D, WebGL and WebGPU from a page, Shadertoy, three.js, @react-three/fiber, the ocean example.

## Limits

WebGL, because of the system's OpenGL (measured on an Apple M5 Pro, "4.1 Metal"):

- No ETC2 or EAC textures, which WebGL 2 leaves to an extension. S3TC is there.
- Lines are 1 pixel wide.
- RGB565 is stored as RGB8.
- `ANY_SAMPLES_PASSED_CONSERVATIVE` counts exactly.
- Context loss is never reported.
- An index past the end of a uniform array in a shader isn't guarded and can read other memory of the process. Chromium guards it.
- The first draw with new indexes waits for the GPU, because the highest index has to be known. Later draws with the same range don't.

ANGLE would replace this. Its libGLESv2.dylib is 6.56 MB in Chromium 151.

WebGPU:

- An index outside of an array, vector or matrix reads or writes its last element. `textureLoad` reads the nearest texel and `textureStore` writes nothing. Vertices past the end of a buffer are errors, or zeros when only the GPU knows. Indirect draws and dispatches out of range do nothing.
- These guards are in the translated shader. `__dominion.gfx.gpu` takes Metal source, so a page that calls it directly can leave them out and read other memory of the process. The same holds for GLSL.
- Shaders that never end, and draws of billions of vertices, are only stopped by the system.
- Validation is partial. Some mistakes that are errors in Chromium do nothing, such as a buffer without the usage flag for what is done with it.
- The canvas format is `bgra8unorm` only. No timestamp queries, ETC2 or ASTC textures, external textures, or `multisample.mask`.

There is no SharedArrayBuffer in the system's JavaScriptCore, so WebAssembly with threads doesn't run.
