// GPU-side debug draw (M05 R5). Include it, bind the graph buffer `debug.lines` at group 3 binding 0 (reads and writes),
// and call debugLine(): lines land in the same buffer as the CPU ones and are drawn by `debug.lines` with one indirect call.
struct DebugLine {
  a: vec3f,
  color: u32,
  b: vec3f,
  flags: u32,
}

// The header is the indirect draw args: 2 vertices × instanceCount lines.
struct DebugLines {
  vertexCount: u32,
  instanceCount: atomic<u32>,
  firstVertex: u32,
  firstInstance: u32,
  lines: array<DebugLine>,
}

@group(3) @binding(0) var<storage, read_write> debugLines: DebugLines;

// color: linear RGB in [0, 1]. Lines past the buffer's capacity are dropped (the draw clips them too).
fn debugLine(a: vec3f, b: vec3f, color: vec3f) {
  let i = atomicAdd(&debugLines.instanceCount, 1u);
  if i < arrayLength(&debugLines.lines) {
    debugLines.lines[i] = DebugLine(a, pack4x8unorm(vec4f(color, 1.0)), b, 0u);
  }
}
