// M06 R4–R6, R12: an id list into the G-buffer and depth (pass 1: last frame's visible set; pass 2: the newly visible),
// one indirect draw per (mesh, LOD) slot. Targets in `GBUFFER` key order (gpu/conventions.ts).
// With `indirect-first-instance` the args carry the slot's base; without, the slot comes from a dynamic-offset uniform.
#include "shared/layout.wgsl"
#include "shared/math.wgsl"
#include "shared/color.wgsl"

struct Slot {
  count: u32,
  base: u32,
}

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<storage, read> instances: array<InstanceGpu>;
@group(1) @binding(1) var<storage, read> slots: array<Slot>;
@group(1) @binding(2) var<storage, read> ids: array<u32>;
#if HAS_FIRST_INSTANCE
#else
@group(3) @binding(0) var<uniform> slot: u32;
#endif
#if VIEW
// R13: depth only, from one of the extra views (its index per render pass, as a dynamic offset).
@group(2) @binding(0) var<storage, read> views: array<mat4x4f>;
@group(2) @binding(1) var<uniform> view: u32;

// Mirror the three proxy faces toward the orthographic light rather than the eye.
@vertex fn caster(@location(0) pos:vec3f,@builtin(instance_index) i:u32)->@builtin(position) vec4f{
  let vp=views[view];
  let light=vec3f(vp[0].z,vp[1].z,vp[2].z);
  let model=instances[instanceId(i)].model;
  let cornerPos=select(-pos,pos,(model*light).xyz>=vec3f(0));
  return vp*vec4f(vec4f(cornerPos,1)*model,1);
}
#endif

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) normal: vec3f,
  @location(1) @interpolate(flat) material: u32,
  @location(2) clip: vec4f,
  @location(3) prev: vec4f,
  @location(4) ao:f32,
}

struct GBuffer {
  @location(0) albedo: vec4f,
  @location(1) normal: vec4u,
  @location(2) velocity: vec2f,
}

fn instanceId(i: u32) -> u32 {
#if HAS_FIRST_INSTANCE
  return ids[i];
#else
  return ids[slots[slot].base + i];
#endif
}

#if MOTION
@group(1) @binding(3) var<storage,read> previous:array<InstanceGpu>;
#endif
fn previousClip(id:u32,local:vec3f,world:vec4f)->vec4f{
#if MOTION
  let old=previous[id];
  let now=instances[id];
  if old.id!=now.id || old.mesh!=now.mesh || old.material!=now.material {return vec4f(0,0,0,-1);}
  return frame.prevViewProj*vec4f(vec4f(local,1)*old.model,1);
#else
  return frame.prevViewProj*world;
#endif
}
fn raster(c: vec4f) -> vec4f {
  return c + vec4f(frame.jitter * vec2f(2,-2) / frame.renderSize * c.w,0,0);
}

@vertex fn vs(@location(0) pos: vec3f, @location(1) normal: vec2f, @location(2) uv:vec2f, @builtin(instance_index) i: u32) -> Varyings {
  let inst = instances[instanceId(i)];
  let world = vec4f(vec4f(pos, 1.0) * inst.model, 1.0);
#if VIEW
  let clip = views[view] * world;
#else
  let clip = frame.viewProj * world;
#endif
  return Varyings(raster(clip), vec4f(octDecode(normal), 0.0) * inst.model, inst.material, clip, previousClip(instanceId(i),pos,world),uv.y);
}

@fragment fn fs(in: Varyings) -> GBuffer {
  return surface(in);
}

fn surface(in: Varyings) -> GBuffer {
  let n = octEncode(normalize(in.normal)) * 0.5 + 0.5;
  let code = in.material >> 24u;
  let id = select(0u, code & 15u, code < 32u);
  let albedo = srgbDecode(unpack4x8unorm(in.material).rgb);
  // Screen uv (y down) moved since last frame.
  let velocity = (in.clip.xy / in.clip.w - in.prev.xy / max(in.prev.w,0.00001)) * vec2f(0.5, -0.5);
  return GBuffer(vec4f(albedo, select(1.0,in.ao,code>=16u && code<32u)), vec4u(vec2u(round(n * 65535.0)), u32(round(select(0.5,0.18+0.1*f32(id%8u),id!=0u)*65535.0)), id), select(vec2f(2),velocity,in.prev.w>0));
}

#if VIEW
#else

// The proxy is reflected onto the three faces nearest the camera.
// Clip a local ray against the 13 pairs of opposite planes of the bevelled solid.
struct Proxy {
  @builtin(position) pos: vec4f,
  @location(0) local: vec3f,
  @location(1) @interpolate(flat) eye: vec3f,
  @location(2) @interpolate(flat) extent: vec3f,
  @location(3) @interpolate(flat) id: u32,
}

@vertex fn boxVs(@location(0) p: vec3f, @builtin(instance_index) i: u32) -> Proxy {
  let id = instanceId(i);
  let m = instances[id].model;
  let delta = frame.camPos - vec3f(m[0].w, m[1].w, m[2].w);
  // Procedural bricks are rigid with a uniform scale.
  let eye = (m * delta).xyz / dot(m[0].xyz, m[0].xyz);
  let local = select(-p, p, eye >= vec3f(0.0));
  return Proxy(raster(frame.viewProj * vec4f(vec4f(local, 1.0) * m, 1.0)), local, eye, abs(p), id);
}

struct BoxHit {
  @location(0) albedo: vec4f,
  @location(1) normal: vec4u,
  @location(2) velocity: vec2f,
  @builtin(frag_depth) depth: f32,
}

@fragment fn boxFs(in: Proxy) -> BoxHit {
  let planes = array<vec3f, 13>(
    vec3f(1,0,0), vec3f(0,1,0), vec3f(0,0,1),
    vec3f(1,1,0), vec3f(1,-1,0), vec3f(1,0,1), vec3f(1,0,-1), vec3f(0,1,1), vec3f(0,1,-1),
    vec3f(1,1,1), vec3f(1,-1,1), vec3f(1,1,-1), vec3f(1,-1,-1));
  let h = in.extent;
  let bevel = min(h.x, min(h.y, h.z)) * BRICK_BEVEL;
  let dir = normalize(in.local - in.eye);
  var enter = -1e20;
  var leave = 1e20;
  var normal = vec3f(0.0);
  for (var k = 0u; k < 13u; k++) {
    let n = planes[k];
    let radius = dot(abs(n), h) - (dot(n, n) - 1.0) * bevel;
    let speed = dot(n, dir);
    let at = dot(n, in.local);
    if abs(speed) < 1e-7 {
      if abs(at) > radius { discard; }
      continue;
    }
    let near = (-sign(speed) * radius - at) / speed;
    if near > enter {
      normal = -sign(speed) * n;
      enter = near;
    }
    leave = min(leave, (sign(speed) * radius - at) / speed);
  }
  if enter > leave { discard; }
  let inst = instances[in.id];
  let world = vec4f(vec4f(in.local + enter * dir, 1.0) * inst.model, 1.0);
  let clip = frame.viewProj * world;
  let g = surface(Varyings(clip, vec4f(normal, 0.0) * inst.model, inst.material, clip, previousClip(in.id,in.local+enter*dir,world),1));
  return BoxHit(g.albedo, g.normal, g.velocity, clip.z / clip.w);
}
#endif
