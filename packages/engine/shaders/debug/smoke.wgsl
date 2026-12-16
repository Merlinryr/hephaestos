// gpu-smoke: compute writes a gradient (octahedral normals + hash dither), a fullscreen pass blits it. Independent of caps and tier.
#include "shared/math.wgsl"
#include "shared/color.wgsl"
#include "shared/hash.wgsl"

@group(0) @binding(0) var gradient: texture_storage_2d<rgba8unorm, write>;

@compute @workgroup_size(8, 8) fn fill(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(gradient);
  if (any(id.xy >= size)) {
    return;
  }
  let uv = (vec2f(id.xy) + 0.5) / vec2f(size);
  let n = octDecode(uv * 2.0 - 1.0);
  let dither = (hashUnit(pcg2(id.xy)) - 0.5) / 255.0;
  textureStore(gradient, id.xy, vec4f(srgbEncode(n * 0.5 + 0.5) + dither, 1.0));
}

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn vs(@builtin(vertex_index) i: u32) -> Varyings {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Varyings(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}

@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearClamp: sampler;

@fragment fn fs(in: Varyings) -> @location(0) vec4f {
  return textureSample(source, linearClamp, in.uv);
}
