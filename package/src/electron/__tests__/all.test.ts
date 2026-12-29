// Every test of the electron module. Run it as sdks/main/__tests__/expect.ts says, with this file.
// The first one relies on what host.ts answers before app.ts is loaded.
import "../system.test.ts";
import "./attack.test.ts";
import "./electron.test.ts";
import "./members.test.ts";
import "./surface.test.ts";
