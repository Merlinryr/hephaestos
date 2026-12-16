// graph-history: blends this frame's hdr into last frame's trail (a history resource), so motion leaves a fading trail.
@group(1) @binding(0) var linearClamp: sampler;
@group(1) @binding(1) var current: texture_2d<f32>;
@group(1) @binding(2) var previous: texture_2d<f32>;

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}

@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Varyings {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Varyings(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}

@fragment fn blend(in: Varyings) -> @location(0) vec4f {
  return mix(textureSample(previous, linearClamp, in.uv), textureSample(current, linearClamp, in.uv), 0.35);
}
