// The picture of `runWGPUViewTest`: a triangle, with one of two shaders. Electrobun shows a cube that follows the mouse.
import type { GPU } from "../../ui-core/canvas/webgpu.ts";

const CODE = `
struct Out { @builtin(position) at: vec4f, @location(0) color: vec3f }
@vertex fn corner(@builtin(vertex_index) i: u32) -> Out {
	var at = array<vec2f, 3>(vec2f(0.0, 0.7), vec2f(-0.7, -0.7), vec2f(0.7, -0.7));
	var color = array<vec3f, 3>(vec3f(1.0, 0.2, 0.2), vec3f(0.2, 1.0, 0.2), vec3f(0.2, 0.4, 1.0));
	return Out(vec4f(at[min(i, 2u)], 0.0, 1.0), color[min(i, 2u)]);
}
@fragment fn smooth_(v: Out) -> @location(0) vec4f { return vec4f(v.color, 1.0); }
@fragment fn striped(v: Out) -> @location(0) vec4f { return vec4f(v.color * step(0.5, fract(v.at.y / 16.0)), 1.0); }
`;

export async function drawTest(gpu: GPU, context: { configure(options: any): void; getCurrentTexture(): any }, shader: number): Promise<void> {
	const adapter = await gpu.requestAdapter();
	if (!adapter) throw new Error("There is no GPU.");
	const device = await adapter.requestDevice();
	const format = gpu.getPreferredCanvasFormat();
	context.configure({ device, format });
	const module = device.createShaderModule({ code: CODE });
	const pipeline = device.createRenderPipeline({
		layout: "auto",
		vertex: { module, entryPoint: "corner" },
		fragment: { module, entryPoint: shader === 1 ? "striped" : "smooth_", targets: [{ format }] },
	});
	const encoder = device.createCommandEncoder();
	const pass = encoder.beginRenderPass({
		colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: [0.05, 0.05, 0.08, 1], loadOp: "clear", storeOp: "store" }],
	});
	pass.setPipeline(pipeline);
	pass.draw(3);
	pass.end();
	device.queue.submit([encoder.finish()]);
}
