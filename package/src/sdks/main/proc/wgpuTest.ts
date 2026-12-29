import { on } from "./core.ts";

// `runWGPUViewTest`, from the app or from a page's tag. Most apps never run it, so WebGPU stays in a file of its own until then.
on("wgpuViewTest", async ({ id, shader }) => {
	try {
		await (await import("../webgpuAdapter.ts")).drawViewTest(id, shader);
	} catch (error) {
		console.error(`The GPU test of view ${id} failed:`, error);
	}
});
