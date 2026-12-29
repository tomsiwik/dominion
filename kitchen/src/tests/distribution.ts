import { app, Insights, Sidecar, SidecarError, Updater } from "dominion/main";
import { ok, same, sleep, type Test } from "../main/harness.ts";

async function readAll(sidecar: Sidecar, until: (text: string) => boolean): Promise<string> {
	const buffer = new Uint8Array(4096);
	let text = "";
	while (!until(text)) {
		const n = sidecar.read("stdout", buffer);
		if (n === 0) break;
		if (n === null) await sleep(10);
		else text += new TextDecoder().decode(buffer.subarray(0, n));
	}
	return text;
}

export const distribution: Test[] = [
	{
		area: "Updater", name: "the app knows its own version", needs: "mac",
		async run() {
			const info = await Updater.getLocalInfo();
			same(info.identifier, "dev.dominion.kitchen");
			ok(/^\d+\.\d+\.\d+/.test(info.version));
		},
	},
	{
		area: "Updater", name: "a build without a release host never updates", needs: "mac",
		async run() { same((await Updater.checkForUpdate()).updateAvailable, false); },
	},
	{
		area: "Installation", name: "the id stays the same", needs: "person", steps: "The app keeps a random id in its own folder.",
		run() {
			const id = app.getInstallationId();
			ok(id && /^[a-f0-9]{32}$/.test(id));
			same(app.getInstallationId(), id);
		},
	},
	{
		area: "Insights", name: "off without settings", needs: "safe",
		run() {
			same(Insights.track("kitchen.opened"), false);
			same(Insights.getInstallationId(), null);
		},
	},
	{
		area: "Sidecar", name: "starts, repeats its input, and ends", needs: "mac",
		async run() {
			const sidecar = Sidecar.start("echo", { args: ["hello"], env: { GREETING: "world" } });
			try {
				same(await readAll(sidecar, (t) => t.includes("\n")), "hello world\n");
				same(sidecar.write(new TextEncoder().encode("ping\n")), 5);
				same(await readAll(sidecar, (t) => t.includes("\n")), "ping\n");
				same(sidecar.wait(), null);
				sidecar.closeInput();
				same(sidecar.wait(5000), { kind: "exited", code: 7 });
			} finally {
				sidecar.release();
			}
		},
	},
	{
		area: "Sidecar", name: "refuses what the config doesn't declare", needs: "mac",
		run() {
			const refused = (start: () => Sidecar) => {
				try { start().release(); return "started"; }
				catch (error) { return error instanceof SidecarError ? error.status : String(error); }
			};
			same(refused(() => Sidecar.start("other")), "denied");
			same(refused(() => Sidecar.start("echo", { env: { PATH: "/tmp" } })), "denied");
			same(refused(() => Sidecar.start("../echo")), "invalid_argument");
		},
	},
];
