// graph-basic: a triangle spinning with frame.time, textured by smoke.gradient into HDR, then tonemapped to the canvas.
#include "shared/layout.wgsl"
#include "shared/color.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var source: texture_2d<f32>;
@group(1) @binding(1) var linearClamp: sampler;

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn triangle(@builtin(vertex_index) i: u32) -> Varyings {
  let a = frame.time * 1.5 + f32(i) * 2.0943951;
  let p = vec2f(cos(a) * frame.renderSize.y / frame.renderSize.x, sin(a)) * 0.8;
  return Varyings(vec4f(p, 0.0, 1.0), p * 0.5 + 0.5);
}

@fragment fn shade(in: Varyings) -> @location(0) vec4f {
  return vec4f(srgbDecode(textureSample(source, linearClamp, in.uv).rgb) * 4.0, 1.0);
}

@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Varyings {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Varyings(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}

// Reinhard, then sRGB: a stand-in for the M07 display pass.
@fragment fn post(in: Varyings) -> @location(0) vec4f {
  let c = textureSample(source, linearClamp, in.uv).rgb;
  return vec4f(srgbEncode(c / (1.0 + c)), 1.0);
}
