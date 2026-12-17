// M06 R4/R5: an id list to depth (pass 1: last frame's visible set; pass 2: the newly visible), one indirect draw per (mesh, LOD) slot.
// With `indirect-first-instance` the args carry the slot's base; without, the slot comes from a dynamic-offset uniform.
#include "shared/layout.wgsl"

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

@vertex fn vs(@location(0) pos: vec3f, @builtin(instance_index) i: u32) -> @builtin(position) vec4f {
#if HAS_FIRST_INSTANCE
  let inst = instances[ids[i]];
#else
  let inst = instances[ids[slots[slot].base + i]];
#endif
  return frame.viewProj * vec4f(vec4f(pos, 1.0) * inst.model, 1.0);
}
