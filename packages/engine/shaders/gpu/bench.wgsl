// Tier microbenchmark: additive fullscreen overdraw (fill rate) and an integer-hash loop (compute).
#include "shared/hash.wgsl"

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

@fragment fn fs(@builtin(position) p: vec4f) -> @location(0) vec4f {
  return vec4f(p.xy * 1e-6, 0.0, 1.0 / 16.0);
}

@group(0) @binding(0) var<storage, read_write> sink: u32;

@compute @workgroup_size(64) fn cs(@builtin(global_invocation_id) id: vec3u) {
  var h = id.x + id.y * 16384u;
  for (var i = 0u; i < 64u; i++) {
    h = pcg(h);
  }
  if (h == 0u) {
    sink = h;
  }
}
