# Examples

State on 2026-12-28, with the new renderer in a release host. The screenshots were compared by eye with Chromium (`vite dev`) at the same size and scale. None of the three matches yet.

| App | Builds | Opens in the host | Clicks | Differs from Chromium | Fails |
| --- | --- | --- | --- | --- | --- |
| helloworld | yes | yes | yes: counter to 2, answer from the main context | the heading is about 164 px wide, 161 in Chromium | |
| tanstack-start | yes | yes | yes: About changes the route. About itself was not compared | no uppercase from `text-transform`, smaller list bullets | web fonts from Google Fonts do not load, server functions do not run |
| zerolang | yes, all checks of `zero` pass | yes, the sum is right | yes: typing a character gives the right new sum | another monospace font | |

## Upstream apps

None has been built yet. The list covers create-vite's templates, solidjs/templates, Solid's own examples, TodoMVC, React's tic-tac-toe, TanStack Router and Query, Motion, three.js, @react-three/fiber, a shader page and zerolang's ocean-wasm. The script that fetches and builds them is not written yet.
