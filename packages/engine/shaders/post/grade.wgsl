#include "shared/color.wgsl"
@group(1) @binding(0) var linearClamp: sampler;
@group(1) @binding(1) var source: texture_2d<f32>;
struct Varyings { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Varyings {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Varyings(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
// Lift/gamma/gain then saturation, on linear HDR. Warm, punchy look so the golden shows it.
const LIFT = vec3f(0.02, 0.0, -0.01);
const GAMMA = vec3f(0.9, 1.0, 1.1);
const GAIN = vec3f(1.15, 1.0, 0.85);
const SATURATION = 1.6;
@fragment fn grade(in: Varyings) -> @location(0) vec4f {
  let s = textureSample(source, linearClamp, in.uv);
  let c = pow(max(s.rgb * GAIN + LIFT, vec3f(0.0)), GAMMA);
  let y = luminance(c);
  return vec4f(max(mix(vec3f(y), c, SATURATION), vec3f(0.0)), s.a);
}
