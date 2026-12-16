// Debug lines (M05 R4/R5): CPU and GPU lines from one buffer, one indirect draw per pipeline.
// ON_TOP = 1: lines flagged on-top, without depth test (gizmos); 0: the others, depth-tested against the scene.
#include "shared/layout.wgsl"

struct DebugLine {
  a: vec3f,
  color: u32,
  b: vec3f,
  flags: u32,
}

struct DebugLines {
  vertexCount: u32,
  instanceCount: u32,
  firstVertex: u32,
  firstInstance: u32,
  lines: array<DebugLine>,
}

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<storage, read> lines: DebugLines;

struct Varyings {
  @builtin(position) pos: vec4f,
  @location(0) color: vec3f,
}

@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Varyings {
  if i >= arrayLength(&lines.lines) {
    return Varyings(vec4f(0.0, 0.0, -1.0, 1.0), vec3f(0.0));
  }
  let l = lines.lines[i];
  if (l.flags & 1u) != ON_TOP {
    return Varyings(vec4f(0.0, 0.0, -1.0, 1.0), vec3f(0.0));
  }
  let p = select(l.a, l.b, v == 1u);
  return Varyings(frame.viewProj * vec4f(p, 1.0), unpack4x8unorm(l.color).rgb);
}

@fragment fn fs(in: Varyings) -> @location(0) vec4f {
  // x2: lines stay readable through the display tonemap.
  return vec4f(in.color * 2.0, 1.0);
}
