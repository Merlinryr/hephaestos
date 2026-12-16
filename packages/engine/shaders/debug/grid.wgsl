// Infinite grid on y = 0 (M05 R3): analytic lines with fwidth AA, 1 m and 10 m levels that fade with distance
// and with line density, red X and blue Z axes, depth-tested against the scene depth (reverse-Z).
#include "shared/layout.wgsl"
#include "shared/fullscreen.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(1) var depth: texture_2d<f32>;

// Coverage of lines every `size` metres, faded out as they get denser than ~2 px apart (no moiré).
fn lines(p: vec2f, size: f32) -> f32 {
  let c = p / size;
  let w = fwidth(c);
  let d = abs(fract(c - 0.5) - 0.5) / max(w, vec2f(1e-6));
  let density = smoothstep(0.08, 0.25, max(w.x, w.y));
  return (1.0 - min(min(d.x, d.y), 1.0)) * (1.0 - density);
}

fn axis(v: f32) -> f32 {
  return 1.0 - min(abs(v) / max(fwidth(v), 1e-6) * 0.6, 1.0);
}

@fragment fn grid(in: Screen) -> @location(0) vec4f {
  let h = frame.invViewProj * vec4f(uvToNdc(in.uv), 1.0, 1.0);
  let dir = normalize(h.xyz / h.w - frame.camPos);
  let t = -frame.camPos.y / dir.y;
  let p = frame.camPos + dir * max(t, 0.0);
  // Derivatives before any branch: they need uniform control flow.
  let minor = lines(p.xz, 1.0);
  let major = lines(p.xz, 10.0);
  let ax = axis(p.z);
  let az = axis(p.x);
  let clip = frame.viewProj * vec4f(p, 1.0);
  let scene = textureLoad(depth, vec2i(in.pos.xy), 0).r;
  // Coplanar with a floor at y = 0 counts as in front.
  let visible = t > 0.0 && clip.z / clip.w >= scene * 0.9999;
  let fade = 1.0 - smoothstep(15.0, 80.0, length(p - frame.camPos));
  var color = vec3f(0.5);
  var a = max(minor * 0.25, major * 0.5);
  color = mix(color, vec3f(0.9, 0.15, 0.1), ax);
  color = mix(color, vec3f(0.1, 0.3, 0.95), az * (1.0 - ax));
  a = max(a, max(ax, az) * 0.9) * fade * select(0.0, 1.0, visible);
  return vec4f(color, a);
}
