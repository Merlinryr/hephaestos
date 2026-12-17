// M06 R12: the G-buffer shown before M07. `lit` is debug.solids' Lambert + hemisphere ambient, `normals` the normals view.
// SUN (a define): vec4f(direction to the sun, intensity).
#include "shared/layout.wgsl"
#include "shared/math.wgsl"
#include "shared/color.wgsl"
#include "shared/fullscreen.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var linearClamp: sampler;
@group(1) @binding(1) var albedo: texture_2d<f32>;
@group(1) @binding(2) var normal: texture_2d<u32>;
@group(1) @binding(3) var depth: texture_2d<f32>;

fn normalAt(px: vec2i) -> vec3f {
  return octDecode(vec2f(textureLoad(normal, px, 0).xy) / 65535.0 * 2.0 - 1.0);
}

@fragment fn lit(in: Screen) -> @location(0) vec4f {
  let px = vec2i(in.pos.xy);
  if textureLoad(depth, px, 0).r <= 0.0 {
    // debug.solids' clear colour.
    return vec4f(0.05, 0.055, 0.065, 1.0);
  }
  let n = normalAt(px);
  let ambient = mix(vec3f(0.18, 0.16, 0.14), vec3f(0.35, 0.45, 0.6), n.y * 0.5 + 0.5);
  let direct = max(dot(n, normalize(SUN.xyz)), 0.0) * SUN.w;
  return vec4f(textureLoad(albedo, px, 0).rgb * (ambient + direct), 1.0);
}

@fragment fn normals(in: Screen) -> @location(0) vec4f {
  let px = vec2i(in.pos.xy);
  if textureLoad(depth, px, 0).r <= 0.0 {
    return vec4f(0.0, 0.0, 0.0, 1.0);
  }
  return vec4f(srgbDecode(normalAt(px) * 0.5 + 0.5), 1.0);
}
