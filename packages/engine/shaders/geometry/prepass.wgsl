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
#endif

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) normal: vec3f,
  @location(1) @interpolate(flat) material: u32,
  @location(2) clip: vec4f,
  @location(3) prev: vec4f,
}

struct GBuffer {
  @location(0) albedo: vec4f,
  @location(1) normal: vec4u,
  @location(2) velocity: vec2f,
}

@vertex fn vs(@location(0) pos: vec3f, @location(1) normal: vec2f, @builtin(instance_index) i: u32) -> Varyings {
#if HAS_FIRST_INSTANCE
  let inst = instances[ids[i]];
#else
  let inst = instances[ids[slots[slot].base + i]];
#endif
  let world = vec4f(vec4f(pos, 1.0) * inst.model, 1.0);
#if VIEW
  let clip = views[view] * world;
#else
  let clip = frame.viewProj * world;
#endif
  // shortcut: instances have no previous model, so velocity is camera motion only; moving instances need one (M07 R5).
  return Varyings(clip, vec4f(octDecode(normal), 0.0) * inst.model, inst.material, clip, frame.prevViewProj * world);
}

@fragment fn fs(in: Varyings) -> GBuffer {
  let n = octEncode(normalize(in.normal)) * 0.5 + 0.5;
  // shortcut: `material` is the packed debug colour, roughness 0.5 and material id 0 until M07 R2's material table.
  let albedo = srgbDecode(unpack4x8unorm(in.material).rgb);
  // Screen uv (y down) moved since last frame.
  let velocity = (in.clip.xy / in.clip.w - in.prev.xy / in.prev.w) * vec2f(0.5, -0.5);
  return GBuffer(vec4f(albedo, 1.0), vec4u(vec2u(round(n * 65535.0)), 32768u, 0u), velocity);
}
