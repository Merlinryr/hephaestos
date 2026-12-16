@group(1) @binding(0) var linearClamp: sampler;
@group(1) @binding(1) var source: texture_2d<f32>;
struct Varyings { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> Varyings {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return Varyings(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
@fragment fn vignette(in: Varyings) -> @location(0) vec4f {
  let d = distance(in.uv, vec2f(0.5));
  return textureSample(source, linearClamp, in.uv) * (1.0 - d * d * 1.5);
}
