// M05 V5 workload and R5 example: a compute pass appending debug lines (a ring of spokes per thread group).
#include "shared/layout.wgsl"
#include "debug/draw.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

@compute @workgroup_size(64) fn append(@builtin(global_invocation_id) id: vec3u) {
  let a = f32(id.x) * 0.0137;
  let r = 1.0 + f32(id.x % 1000u) * 0.004;
  let p = vec3f(cos(a) * r, 0.05 + f32(id.x / 1000u) * 0.02, sin(a) * r);
  debugLine(p, p + vec3f(0.0, 0.05, 0.0), vec3f(0.2, 0.8, 1.0));
}
