// Wireframe (M05 R8): non-indexed draws that pull each corner from the arena index buffer, bound as storage.
// In an indexed draw vertex_index is the index value, so `% 3` only gives the triangle corner here, non-indexed.
// CULLED (M06 R9): one indirect draw per culling list (pass × (mesh, LOD) slot), its args converted by `convert`.
// Otherwise one draw over the whole arena and every instance slot, LOD 0 only. The `lod` fragment colours by LOD.
#include "shared/layout.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<storage, read> instances: array<InstanceGpu>;
@group(1) @binding(1) var<storage, read> indices: array<u32>;
// Arena vertices: position xyz, then normal and uv, 5 words a vertex.
@group(1) @binding(2) var<storage, read> vertices: array<f32>;
@group(1) @binding(3) var<storage, read> meshes: array<MeshGpu>;

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) bary: vec3f,
  @location(1) @interpolate(flat) lod: u32,
}

const CLIPPED = Varyings(vec4f(0.0, 0.0, -1.0, 1.0), vec3f(0.0), 0u);

fn corner(inst: InstanceGpu, v: u32, lod: u32) -> Varyings {
  let mesh = meshes[inst.mesh];
  var index = v;
  var mirror = vec3f(1.0);
  if lod == 1u && mesh.lodSize.w < 0.0 {
    // Match boxVs. Reverse the inward proxy winding unless the reflection already did.
    let m = inst.model;
    let eye = m * (frame.camPos - vec3f(m[0].w, m[1].w, m[2].w));
    mirror = select(-mirror, mirror, eye.xyz >= vec3f(0.0));
    if mirror.x * mirror.y * mirror.z > 0.0 {
      index = v / 3u * 3u + 2u - v % 3u;
    }
  }
  let k = (indices[index] + mesh.baseVertex) * 5u;
  let p = mirror * vec3f(vertices[k], vertices[k + 1u], vertices[k + 2u]);
  var bary = vec3f(0.0);
  bary[v % 3u] = 1.0;
  return Varyings(frame.viewProj * vec4f(vec4f(p, 1.0) * inst.model, 1.0), bary, lod);
}

#if CULLED
// The culling's lists: n rows per pass region, region sizes in words.
struct Lists {
  n: u32,
  args: u32,
  slots: u32,
  ids: u32,
}

@group(1) @binding(4) var<uniform> lists: Lists;
@group(1) @binding(5) var<storage, read> ids: array<u32>;
@group(1) @binding(6) var<storage, read> bases: array<u32>;
// Raw words: Args rows (5) and Slot rows (2), per pass region.
@group(1) @binding(7) var<storage, read> args: array<u32>;
@group(1) @binding(8) var<storage, read> slots: array<u32>;
@group(2) @binding(0) var<uniform> draw: u32;
// `convert` only: vertex shaders cannot write storage.
@group(3) @binding(0) var<storage, read_write> basesOut: array<u32>;
@group(3) @binding(1) var<storage, read_write> wire: array<u32>;

// Draw d = pass × n + slot: indexed (indexCount, instanceCount, firstIndex, …) → non-indexed (vertexCount, instanceCount,
// firstVertex = firstIndex, firstInstance 0), plus the list's first id in `ids`.
@compute @workgroup_size(64)
fn convert(@builtin(global_invocation_id) g: vec3u) {
  let d = g.x;
  if d >= 2u * lists.n {
    return;
  }
  let p = d / lists.n;
  let s = d % lists.n;
  let a = p * lists.args + s * 5u;
  wire[d * 4u] = args[a];
  wire[d * 4u + 1u] = args[a + 1u];
  wire[d * 4u + 2u] = args[a + 2u];
  wire[d * 4u + 3u] = 0u;
  basesOut[d] = p * lists.ids + slots[p * lists.slots + s * 2u + 1u];
}

@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Varyings {
  return corner(instances[ids[bases[draw] + i]], v, draw % lists.n % MAX_LODS);
}
#else
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Varyings {
  let inst = instances[i];
  let m = meshes[min(inst.mesh, arrayLength(&meshes) - 1u)];
  // Only the instance's LOD 0 triangles. Index ranges start on a triangle, so v % 3 is still the corner.
  if (inst.flags & 1u) == 0u || inst.mesh >= arrayLength(&meshes) || v - m.firstIndex.x >= m.indexCount.x {
    return CLIPPED;
  }
  return corner(inst, v, 0u);
}
#endif

// Distance to the nearest edge in pixels via fwidth: about one pixel wide, antialiased, at any distance.
@fragment fn fs(in: Varyings) -> @location(0) vec4f {
  let d = in.bary / max(fwidth(in.bary), vec3f(1e-6));
  let a = 1.0 - clamp(min(d.x, min(d.y, d.z)) - 0.5, 0.0, 1.0);
  if a <= 0.0 {
    discard;
  }
  return vec4f(vec3f(0.25, 0.9, 0.55) * 2.0, a);
}

// LOD view: 0 green, 1 yellow, 2 orange, 3 red, with the edges darkened.
@fragment fn lod(in: Varyings) -> @location(0) vec4f {
  let colors = array(vec3f(0.1, 0.7, 0.2), vec3f(0.8, 0.75, 0.1), vec3f(0.9, 0.4, 0.05), vec3f(0.85, 0.08, 0.05));
  let d = in.bary / max(fwidth(in.bary), vec3f(1e-6));
  let edge = 1.0 - clamp(min(d.x, min(d.y, d.z)) - 0.5, 0.0, 1.0);
  return vec4f(colors[min(in.lod, 3u)] * (1.0 - 0.5 * edge), 1.0);
}
