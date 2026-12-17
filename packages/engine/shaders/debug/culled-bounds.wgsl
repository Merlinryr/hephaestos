// M06 R9: the AABB of every live instance the culling rejected this frame, as GPU debug lines (M05 R5).
// Only those whose bounding sphere centre is in front of the camera and near the screen: the line buffer holds ~10k boxes.
#include "shared/layout.wgsl"
#include "debug/draw.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<storage, read> instances: array<InstanceGpu>;
@group(1) @binding(1) var<storage, read> meshes: array<MeshGpu>;
@group(1) @binding(2) var<storage, read> visible: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if i >= arrayLength(&instances) || i >= arrayLength(&visible) || visible[i] != 0u {
    return;
  }
  let inst = instances[i];
  if (inst.flags & 1u) == 0u || inst.mesh == 0u || inst.mesh >= arrayLength(&meshes) {
    return;
  }
  let m = meshes[inst.mesh];
  let c = frame.viewProj * vec4f(vec4f(m.sphere.xyz, 1.0) * inst.model, 1.0);
  if c.w <= 0.0 || any(abs(c.xy) > vec2f(c.w * 1.1)) {
    return;
  }
  // 12 edges: from each corner k, towards the corners that differ in one axis bit.
  for (var k = 0u; k < 8u; k++) {
    let a = vec4f(select(m.aabbMin, m.aabbMax, vec3<bool>((k & 1u) != 0u, (k & 2u) != 0u, (k & 4u) != 0u)), 1.0) * inst.model;
    for (var bit = 1u; bit < 8u; bit <<= 1u) {
      if (k & bit) == 0u {
        let j = k | bit;
        let b = vec4f(select(m.aabbMin, m.aabbMax, vec3<bool>((j & 1u) != 0u, (j & 2u) != 0u, (j & 4u) != 0u)), 1.0) * inst.model;
        debugLine(a, b, vec3f(1.0, 0.15, 0.1));
      }
    }
  }
}
