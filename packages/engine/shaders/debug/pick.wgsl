// Selection picking (M05 R7): instance ids (handles) into a 1×1 r32uint target, through a matrix that maps the clicked pixel to the whole viewport.
#include "shared/layout.wgsl"

@group(0) @binding(0) var<uniform> pickViewProj: mat4x4f;
@group(0) @binding(1) var<storage, read> instances: array<InstanceGpu>;
@group(0) @binding(2) var<storage, read> meshes: array<MeshGpu>;

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) @interpolate(flat) id: u32,
}

@vertex fn vs(@location(0) pos: vec3f, @builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Varyings {
  let inst = instances[i];
  let m = meshes[min(inst.mesh, arrayLength(&meshes) - 1u)];
  if (inst.flags & 1u) == 0u || inst.mesh >= arrayLength(&meshes) || v - m.baseVertex >= m.vertexCount {
    return Varyings(vec4f(0.0, 0.0, -1.0, 1.0), 0u);
  }
  return Varyings(pickViewProj * vec4f(vec4f(pos, 1.0) * inst.model, 1.0), inst.id);
}

@fragment fn fs(in: Varyings) -> @location(0) u32 {
  return in.id;
}
