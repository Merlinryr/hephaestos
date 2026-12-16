// View modes (M05 R9): visualizations written to hdr as linear values, then shown by `present` without tonemapping.
#include "shared/layout.wgsl"
#include "shared/color.wgsl"
#include "shared/fullscreen.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var linearClamp: sampler;
@group(1) @binding(1) var source: texture_2d<f32>;

fn worldAt(px: vec2i, d: f32) -> vec3f {
  let uv = (vec2f(px) + 0.5) / frame.renderSize;
  let h = frame.invViewProj * vec4f(uvToNdc(uv), d, 1.0);
  return h.xyz / h.w;
}

// Linear view distance from reverse-Z infinite depth: d = near / distance.
@fragment fn depthView(in: Screen) -> @location(0) vec4f {
  let d = textureLoad(source, vec2i(in.pos.xy), 0).r;
  let near = frame.proj[3].z;
  let v = select(1.0 - clamp(log2(near / d) / 8.0, 0.0, 1.0), 0.0, d <= 0.0);
  return vec4f(srgbDecode(vec3f(v)), 1.0);
}

// World normals from depth: the cross product of neighbour positions, facing the camera.
@fragment fn normalsView(in: Screen) -> @location(0) vec4f {
  let px = vec2i(in.pos.xy);
  let d = textureLoad(source, px, 0).r;
  if d <= 0.0 {
    return vec4f(0.0, 0.0, 0.0, 1.0);
  }
  let p = worldAt(px, d);
  let px1 = worldAt(px + vec2i(1, 0), textureLoad(source, px + vec2i(1, 0), 0).r);
  let py1 = worldAt(px + vec2i(0, 1), textureLoad(source, px + vec2i(0, 1), 0).r);
  var n = normalize(cross(py1 - p, px1 - p));
  n = select(n, -n, dot(n, frame.camPos - p) < 0.0);
  return vec4f(srgbDecode(n * 0.5 + 0.5), 1.0);
}

// hdr is render-size and the canvas output-size: sample by uv.
@fragment fn present(in: Screen) -> @location(0) vec4f {
  return vec4f(srgbEncode(clamp(textureSample(source, linearClamp, in.uv).rgb, vec3f(0.0), vec3f(1.0))), 1.0);
}
