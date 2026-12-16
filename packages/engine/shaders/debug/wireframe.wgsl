// Wireframe (M05 R8): a non-indexed draw that pulls each corner's index from the index buffer bound as storage.
// In an indexed draw vertex_index is the index value, so `% 3` only gives the triangle corner here, non-indexed.
#include "shared/layout.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<storage, read> instances: array<InstanceGpu>;
@group(1) @binding(1) var<storage, read> indices: array<u32>;
// Interleaved primitives: position xyz, normal xyz, mesh id (as f32 bits), 7 words a vertex.
@group(1) @binding(2) var<storage, read> vertices: array<f32>;

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) bary: vec3f,
}

@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Varyings {
  let inst = instances[i];
  let k = indices[v] * 7u;
  if (inst.flags & 1u) == 0u || inst.mesh != bitcast<u32>(vertices[k + 6u]) {
    return Varyings(vec4f(0.0, 0.0, -1.0, 1.0), vec3f(0.0));
  }
  let p = vec3f(vertices[k], vertices[k + 1u], vertices[k + 2u]);
  var bary = vec3f(0.0);
  bary[v % 3u] = 1.0;
  return Varyings(frame.viewProj * vec4f(vec4f(p, 1.0) * inst.model, 1.0), bary);
}

// Distance to the nearest edge in pixels via fwidth: about one pixel wide, antialiased, at any distance.
@fragment fn fs(in: Varyings) -> @location(0) vec4f {
  let d = in.bary / max(fwidth(in.bary), vec3f(1e-6));
  let a = 1.0 - clamp(min(d.x, min(d.y, d.z)) - 0.5, 0.0, 1.0);
  if a <= 0.0 {
    discard;
  }
  return vec4f(vec3f(0.25, 0.9, 0.55) * 2.0, a);
}
