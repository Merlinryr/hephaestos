// Debug solids (M05 R9b, R7, R9): scene instances whose mesh is a built-in primitive.
// One draw per arena mesh over every slot: a vertex outside the instance's mesh (or of a dead slot) is clipped away.
#include "shared/layout.wgsl"
#include "shared/math.wgsl"
#include "shared/color.wgsl"

struct Params {
  // xyz: direction to the sun, w: intensity.
  sun: vec4f,
  selected: u32,
  outlinePx: f32,
}

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<storage, read> instances: array<InstanceGpu>;
@group(1) @binding(1) var<uniform> params: Params;
@group(1) @binding(2) var<storage, read> meshes: array<MeshGpu>;

struct Vertex {
  @location(0) pos: vec3f,
  // Octahedral.
  @location(1) normal: vec2f,
  // Includes baseVertex, so it is an arena vertex.
  @builtin(vertex_index) index: u32,
}

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) normal: vec3f,
  @location(1) albedo: vec3f,
}

const CLIPPED = Varyings(vec4f(0.0, 0.0, -1.0, 1.0), vec3f(0.0), vec3f(0.0));

fn shown(inst: InstanceGpu, v: Vertex) -> bool {
  let m = meshes[min(inst.mesh, arrayLength(&meshes) - 1u)];
  return (inst.flags & 1u) != 0u && inst.mesh < arrayLength(&meshes) && v.index - m.baseVertex < m.vertexCount;
}

@vertex fn vs(v: Vertex, @builtin(instance_index) i: u32) -> Varyings {
  let inst = instances[i];
  if !shown(inst, v) {
    return CLIPPED;
  }
  let world = vec4f(v.pos, 1.0) * inst.model;
  let normal = vec4f(octDecode(v.normal), 0.0) * inst.model;
  // Until M07 materials, a debug solid's material is its packed RGBA8 sRGB color.
  let albedo = srgbDecode(unpack4x8unorm(inst.material).rgb);
  return Varyings(frame.viewProj * vec4f(world, 1.0), normal, albedo);
}

@fragment fn fs(in: Varyings) -> @location(0) vec4f {
  let n = normalize(in.normal);
  let ambient = mix(vec3f(0.18, 0.16, 0.14), vec3f(0.35, 0.45, 0.6), n.y * 0.5 + 0.5);
  let direct = max(dot(n, normalize(params.sun.xyz)), 0.0) * params.sun.w;
  return vec4f(in.albedo * (ambient + direct), 1.0);
}

// Overdraw view: each layer adds a little heat (2 layers orange, 5+ near white once presented).
@fragment fn overdraw() -> @location(0) vec4f {
  return vec4f(0.2, 0.09, 0.04, 1.0);
}

// Selection outline: back faces pushed out along the clip-space normal by a constant number of pixels.
@vertex fn outlineVs(v: Vertex, @builtin(instance_index) i: u32) -> Varyings {
  let inst = instances[i];
  if !shown(inst, v) || inst.id != params.selected {
    return CLIPPED;
  }
  var clip = frame.viewProj * vec4f(vec4f(v.pos, 1.0) * inst.model, 1.0);
  let n = (frame.viewProj * vec4f(vec4f(octDecode(v.normal), 0.0) * inst.model, 0.0)).xy;
  clip += vec4f(normalize(n + vec2f(1e-6)) * params.outlinePx * 2.0 / frame.renderSize * clip.w, 0.0, 0.0);
  return Varyings(clip, vec3f(0.0), vec3f(0.0));
}

@fragment fn outlineFs() -> @location(0) vec4f {
  return vec4f(1.0, 0.55, 0.1, 1.0) * 3.0;
}
