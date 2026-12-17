// M06 R4/R5: an instance list as one compact id list per (mesh, LOD) slot, plus its indirect draw args.
// count (pass 1: last frame's visible set) or cull (pass 2: newly visible) → scan → scatter: no CPU per-mesh counts.
// Each pass binds its own region of slots, args and ids, so pass 1's lists survive to frame end (R9 draws both).
// Slot = mesh × MAX_LODS + LOD (MAX_LODS: a define from arena.ts). `visible` holds LOD + 1 per instance slot, 0 when culled.
#include "shared/layout.wgsl"

const NONE = 0xffffffffu;
const OCCLUDED = 0xfffffffeu;
// R9 counters, per frame: live instances, frustum-culled, occlusion-culled, drawn (both passes).
const LIVE = 0u;
const FRUSTUM = 1u;
const OCCLUSION = 2u;
const DRAWN = 3u;
// `rank` packs the slot above the rank when slots fit in 10 bits (ranks stay below the 2^22 dispatch cap), so scatter skips the instance.
const RANK_BITS = 22u;

struct Slot {
  count: atomic<u32>,
  base: u32,
}

// drawIndexedIndirect: indexCount, instanceCount, firstIndex, baseVertex, firstInstance.
struct Args {
  indexCount: u32,
  instanceCount: u32,
  firstIndex: u32,
  baseVertex: i32,
  firstInstance: u32,
}

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<storage, read> instances: array<InstanceGpu>;
@group(1) @binding(1) var<storage, read> meshes: array<MeshGpu>;
@group(1) @binding(2) var<storage, read_write> visible: array<u32>;
@group(1) @binding(3) var<storage, read_write> rank: array<u32>;
@group(1) @binding(4) var<storage, read_write> slots: array<Slot>;
@group(1) @binding(5) var<storage, read_write> args: array<Args>;
@group(1) @binding(6) var<storage, read_write> ids: array<u32>;
@group(1) @binding(7) var<storage, read_write> counters: array<atomic<u32>, 4>;
// R13 only: one view-projection per extra view. `rank` then holds one row of instance slots per view.
@group(1) @binding(8) var<storage, read> views: array<mat4x4f>;
@group(2) @binding(0) var hzb: texture_2d<f32>;

var<workgroup> keys: array<u32, 64>;
var<workgroup> bases: array<u32, 64>;
var<workgroup> counts: array<atomic<u32>, 64>;
var<workgroup> tally: array<atomic<u32>, 3>;

fn alive(i: u32) -> bool {
  let inst = instances[i];
  return (inst.flags & 1u) != 0u && inst.mesh != 0u && inst.mesh < arrayLength(&meshes);
}

// A stale flag (reused slot, changed mesh) is clamped to the mesh's LODs: n LODs have n - 1 positive sizes.
fn slotOf(i: u32) -> u32 {
  let mesh = instances[i].mesh;
  let last = dot(vec4u(meshes[mesh].lodSize > vec4f(0.0)), vec4u(1u));
  return mesh * MAX_LODS + min(visible[i] - 1u, last);
}

// Rank of this invocation in `slot` (NONE: none). One global atomic per (workgroup, slot), not per instance (GG2-36).
// Call in uniform control flow.
fn append(l: u32, slot: u32) -> u32 {
  return appendIn(l, slot, 0u, arrayLength(&slots));
}

// slot: NONE or in [at, at + span).
fn appendIn(l: u32, slot: u32, at: u32, span: u32) -> u32 {
  // Common case: one counter per slot. Each lane publishes one aggregated count.
  if span <= 64u {
    var offset = 0u;
    if slot != NONE {
      offset = atomicAdd(&counts[slot - at], 1u);
    }
    workgroupBarrier();
    let n = atomicExchange(&counts[l], 0u);
    if n > 0u {
      bases[l] = atomicAdd(&slots[at + l].count, n);
    }
    workgroupBarrier();
    return select(NONE, bases[min(slot - at, 63u)] + offset, slot != NONE);
  }
  keys[l] = slot;
  workgroupBarrier();
  var first = l;
  var before = 0u;
  var total = 0u;
  for (var k = 0u; k < 64u; k++) {
    if keys[k] == slot {
      first = min(first, k);
      before += select(0u, 1u, k < l);
      total++;
    }
  }
  if slot != NONE && first == l {
    bases[l] = atomicAdd(&slots[slot].count, total);
  }
  workgroupBarrier();
  return select(NONE, bases[first] + before, slot != NONE);
}

fn packed() -> bool {
  return arrayLength(&slots) < 1024u;
}

fn rankOf(slot: u32, r: u32) -> u32 {
  return select(r, (slot << RANK_BITS) | r, packed() && r != NONE);
}

@compute @workgroup_size(64)
fn count(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  let i = g.x;
  let valid = i < arrayLength(&rank);
  var slot = NONE;
  // Frame 0 follows a reset: nothing was visible before it.
  if valid && frame.frame != 0u && i < arrayLength(&instances) && visible[i] != 0u && alive(i) {
    slot = slotOf(i);
  }
  let r = append(l, slot);
  if valid {
    rank[i] = rankOf(slot, r);
  }
}

// Frustum and HZB test of a live instance against this frame's pass 1 depth: its LOD + 1, 0 outside the frustum, OCCLUDED behind the HZB.
// The main camera's LOD of a live instance (R13 views use it too, so casters match what is drawn).
fn lodOf(i: u32) -> u32 {
  let inst = instances[i];
  let m = meshes[inst.mesh];
  let model = inst.model;
  let c0 = vec3f(model[0].x, model[1].x, model[2].x);
  let c1 = vec3f(model[0].y, model[1].y, model[2].y);
  let c2 = vec3f(model[0].z, model[1].z, model[2].z);
  let r = m.sphere.w * sqrt(max(dot(c0, c0), max(dot(c1, c1), dot(c2, c2))));
  // Projected diameter over viewport height; distance, not view depth, so turning the camera keeps the LOD.
  let size = r * frame.proj[1][1] / distance(vec4f(m.sphere.xyz, 1.0) * model, frame.camPos);
  return min(dot(vec4u(vec4f(size) < m.lodSize), vec4u(1u)), MAX_LODS - 1u);
}

fn corner(m: MeshGpu, k: u32) -> vec3f {
  return select(m.aabbMin, m.aabbMax, vec3<bool>((k & 1u) != 0u, (k & 2u) != 0u, (k & 4u) != 0u));
}

fn test(i: u32) -> u32 {
  let inst = instances[i];
  let m = meshes[inst.mesh];
  let model = inst.model;
  let lod = lodOf(i);

  // AABB corners in clip space. Reverse-Z, infinite far: z = near, so z > w is behind the near plane.
  var outside = 31u;
  var crosses = false;
  var lo = vec2f(1e30);
  var hi = vec2f(-1e30);
  var depth = 0.0;
  for (var k = 0u; k < 8u; k++) {
    let c = frame.viewProj * vec4f(vec4f(corner(m, k), 1.0) * model, 1.0);
    outside &= select(0u, 1u, c.x < -c.w) | select(0u, 2u, c.x > c.w) | select(0u, 4u, c.y < -c.w) | select(0u, 8u, c.y > c.w) | select(0u, 16u, c.z > c.w);
    if c.z >= c.w {
      crosses = true;
    } else {
      let n = c.xyz / c.w;
      lo = min(lo, n.xy);
      hi = max(hi, n.xy);
      depth = max(depth, n.z);
    }
  }
  if outside != 0u {
    return 0u;
  }
  if crosses {
    return lod + 1u;
  }
  // Render pixels (y down), clamped to the screen: the HZB pads outside it with near. Mip 0 texels are 2 × 2 pixels.
  let px = frame.renderSize;
  let p0 = vec2u(clamp((vec2f(lo.x, -hi.y) * 0.5 + 0.5) * px, vec2f(0.0), px - 1.0)) / 2u;
  let p1 = vec2u(clamp((vec2f(hi.x, -lo.y) * 0.5 + 0.5) * px, vec2f(0.0), px - 1.0)) / 2u;
  // The mip where the rect spans at most 2 × 2 texels.
  let mip = min(32u - countLeadingZeros(max(p1.x - p0.x, p1.y - p0.y)), textureNumLevels(hzb) - 1u);
  let a = p0 >> vec2u(mip);
  let b = p1 >> vec2u(mip);
  let far = min(min(textureLoad(hzb, a, mip).r, textureLoad(hzb, vec2u(b.x, a.y), mip).r), min(textureLoad(hzb, vec2u(a.x, b.y), mip).r, textureLoad(hzb, b, mip).r));
  return select(OCCLUDED, lod + 1u, depth >= far);
}

// Pass 2: tests every instance, writes its flag for next frame, and lists the visible ones pass 1 did not draw.
@compute @workgroup_size(64)
fn cull(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  let i = g.x;
  let valid = i < arrayLength(&rank);
  var t = NONE;
  if valid && i < arrayLength(&instances) && alive(i) {
    t = test(i);
  }
  let v = select(t, 0u, t == OCCLUDED || t == NONE);
  // One global atomic per counter and workgroup.
  if t != NONE {
    atomicAdd(&tally[LIVE], 1u);
  }
  if t == 0u {
    atomicAdd(&tally[FRUSTUM], 1u);
  }
  if t == OCCLUDED {
    atomicAdd(&tally[OCCLUSION], 1u);
  }
  workgroupBarrier();
  if l < 3u {
    atomicAdd(&counters[l], atomicLoad(&tally[l]));
  }
  var slot = NONE;
  if v != 0u && rank[i] == NONE {
    slot = instances[i].mesh * MAX_LODS + v - 1u;
  }
  if valid {
    visible[i] = v;
  }
  let r = append(l, slot);
  if valid {
    rank[i] = rankOf(slot, r);
  }
}

// One invocation: slots are few (meshes × LODs).
@compute @workgroup_size(1)
fn scan() {
  var base = 0u;
  for (var s = 0u; s < arrayLength(&args); s++) {
    let n = atomicLoad(&slots[s].count);
    // Views repeat the (mesh, LOD) slots once per view.
    let m = meshes[s % (arrayLength(&meshes) * MAX_LODS) / MAX_LODS];
#if VIEW
#if SUN_PROXY
    let lod = s % MAX_LODS;
#else
    // A camera-facing proxy is invalid for a different projection. Keep the same slot but draw its full caster.
    let lod = select(s % MAX_LODS, 0u, m.lodSize.w < 0.0);
#endif
#else
    let lod = s % MAX_LODS;
#endif
    slots[s].base = base;
#if HAS_FIRST_INSTANCE
    args[s] = Args(m.indexCount[lod], n, m.firstIndex[lod], i32(m.baseVertex), base);
#else
    // Must stay 0 without the feature.
    args[s] = Args(m.indexCount[lod], n, m.firstIndex[lod], i32(m.baseVertex), 0u);
#endif
    base += n;
  }
  atomicAdd(&counters[DRAWN], base);
}

@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  if i >= arrayLength(&rank) || rank[i] == NONE {
    return;
  }
  let r = rank[i];
  if packed() {
    ids[slots[r >> RANK_BITS].base + (r & ((1u << RANK_BITS) - 1u))] = i;
  } else {
    ids[slots[slotOf(i)].base + r] = i;
  }
}

// R13: inside the view's side planes. Near and far are left to the view's projection (shadow casters behind it still cast).
#if RECEIVERS
@group(1) @binding(9) var<uniform> receivers:array<vec4u,32>;
#endif
fn inView(i: u32, vp: mat4x4f, layer:u32) -> bool {
  let inst = instances[i];
  let m = meshes[inst.mesh];
  var outside = 15u;
#if RECEIVERS
  var lo=vec2f(1);
  var hi=vec2f(-1);
#endif
  for (var k = 0u; k < 8u; k++) {
    let c = vp * vec4f(vec4f(corner(m, k), 1.0) * inst.model, 1.0);
#if RECEIVERS
    lo=min(lo,c.xy);hi=max(hi,c.xy);
#endif
    outside &= select(0u, 1u, c.x < -c.w) | select(0u, 2u, c.x > c.w) | select(0u, 4u, c.y < -c.w) | select(0u, 8u, c.y > c.w);
  }
#if RECEIVERS
  if outside!=0u {return false;}
  let first=vec2u(clamp(floor(lo*16+16)-1,vec2f(0),vec2f(31)));
  let last=vec2u(clamp(floor(hi*16+16)+1,vec2f(0),vec2f(31)));
  let bits=(0xffffffffu<<first.x)&(0xffffffffu>>(31u-last.x));
  for(var y=first.y;y<=last.y;y++){
    let row=layer*32u+y;
    if (receivers[row/4u][row%4u]&bits)!=0u{return true;}
  }
  return false;
#else
  return outside == 0u;
#endif
}

// R13: every live instance against every extra view, frustum only, listed per (view, mesh, LOD) slot.
@compute @workgroup_size(64)
fn cullViews(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  let i = g.x;
  let live = i < arrayLength(&instances) && alive(i);
  let n = arrayLength(&meshes) * MAX_LODS;
  let cap = arrayLength(&rank) / arrayLength(&views);
  var base = NONE;
  if live {
    base = instances[i].mesh * MAX_LODS + lodOf(i);
  }
  for (var v = 0u; v < arrayLength(&views); v++) {
    var slot = NONE;
    if live && inView(i, views[v],v) {
      slot = v * n + base;
    }
    let r = appendIn(l, slot, v * n, n);
    if i < cap {
      rank[v * cap + i] = r;
    }
  }
}

@compute @workgroup_size(64)
fn scatterViews(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  let n = arrayLength(&meshes) * MAX_LODS;
  let cap = arrayLength(&rank) / arrayLength(&views);
  if i >= cap || i >= arrayLength(&instances) {
    return;
  }
  for (var v = 0u; v < arrayLength(&views); v++) {
    let r = rank[v * cap + i];
    if r != NONE {
      ids[slots[v * n + instances[i].mesh * MAX_LODS + lodOf(i)].base + r] = i;
    }
  }
}
