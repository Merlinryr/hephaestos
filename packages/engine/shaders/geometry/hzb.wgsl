// M06 R4: HZB, min-reduction (reverse-Z: the farthest depth is the smallest). One dispatch writes LEVELS mips (1–5):
// each workgroup reduces a 16 × 16 tile of its first level, then halves it in workgroup memory.
// Reads outside the source are near (1.0, the identity of min): the HZB is a power of two larger than the screen.
#if FROM_DEPTH
@group(1) @binding(0) var src: texture_depth_2d;
#else
@group(1) @binding(0) var src: texture_2d<f32>;
#endif
@group(1) @binding(1) var dst0: texture_storage_2d<r32float, write>;
#if L2
@group(1) @binding(2) var dst1: texture_storage_2d<r32float, write>;
#endif
#if L3
@group(1) @binding(3) var dst2: texture_storage_2d<r32float, write>;
#endif
#if L4
@group(1) @binding(4) var dst3: texture_storage_2d<r32float, write>;
#endif
#if L5
@group(1) @binding(5) var dst4: texture_storage_2d<r32float, write>;
#endif

var<workgroup> tile: array<f32, 256>;

fn load(p: vec2u) -> f32 {
  if any(p >= textureDimensions(src)) {
    return 1.0;
  }
#if FROM_DEPTH
  return textureLoad(src, p, 0);
#else
  return textureLoad(src, p, 0).r;
#endif
}

// Level k of this dispatch (stride 2^k in the tile): the min of four level k - 1 texels.
fn reduce(l: vec2u, k: u32) -> bool {
  workgroupBarrier();
  let s = 1u << k;
  if any(l % s != vec2u(0u)) {
    return false;
  }
  let h = s / 2u;
  let at = l.y * 16u + l.x;
  tile[at] = min(min(tile[at], tile[at + h]), min(tile[at + h * 16u], tile[at + h * 17u]));
  return true;
}

fn store(dst: texture_storage_2d<r32float, write>, p: vec2u, v: f32) {
  if all(p < textureDimensions(dst)) {
    textureStore(dst, p, vec4f(v));
  }
}

@compute @workgroup_size(16, 16)
fn main(@builtin(local_invocation_id) l: vec3u, @builtin(workgroup_id) w: vec3u) {
  let p = w.xy * 16u + l.xy;
  let v = min(min(load(p * 2u), load(p * 2u + vec2u(1u, 0u))), min(load(p * 2u + vec2u(0u, 1u)), load(p * 2u + 1u)));
  store(dst0, p, v);
  tile[l.y * 16u + l.x] = v;
#if L2
  if reduce(l.xy, 1u) {
    store(dst1, p / 2u, tile[l.y * 16u + l.x]);
  }
#endif
#if L3
  if reduce(l.xy, 2u) {
    store(dst2, p / 4u, tile[l.y * 16u + l.x]);
  }
#endif
#if L4
  if reduce(l.xy, 3u) {
    store(dst3, p / 8u, tile[l.y * 16u + l.x]);
  }
#endif
#if L5
  if reduce(l.xy, 4u) {
    store(dst4, p / 16u, tile[l.y * 16u + l.x]);
  }
#endif
}
