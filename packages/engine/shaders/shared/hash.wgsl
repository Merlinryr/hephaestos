// Integer hashing (no sine hashes: they break at low precision) and blue-noise addressing.

// PCG (Jarzynski & Olano 2020, "Hash Functions for GPU Rendering").
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

fn pcg2(v: vec2u) -> u32 {
  return pcg(v.x + pcg(v.y));
}

// Uniform float in [0, 1) from the top 24 bits.
fn hashUnit(h: u32) -> f32 {
  return f32(h >> 8u) * (1.0 / 16777216.0);
}

// Texel of a size×size tiling blue-noise texture for pixel p, shifted each frame along the R2 sequence so temporal accumulation sees fresh noise.
fn blueNoiseIndex(p: vec2u, frame: u32, size: u32) -> vec2u {
  let offset = vec2u(fract(f32(frame % 65536u) * vec2f(0.7548776662, 0.5698402910)) * f32(size));
  return (p + offset) % size;
}
