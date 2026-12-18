// M24 host example: a premultiplied orb. Hosts without a world renderer pass page data through the camera: camPos.xy is the pointer in NDC, camPos.z the hue.
#include "shared/layout.wgsl"
#include "shared/fullscreen.wgsl"

@group(0) @binding(0) var<uniform> frame: FrameUniforms;

@fragment fn orb(in: Screen) -> @location(0) vec4f {
  let aspect = frame.outputSize.x / frame.outputSize.y;
  let p = (uvToNdc(in.uv) - frame.camPos.xy) * vec2f(aspect, 1.0);
  let r = 0.45 + 0.03 * sin(frame.time * 2.0);
  let d = length(p);
  let a = clamp((r - d) * frame.outputSize.y * 0.5, 0.0, 1.0);
  let hue = frame.camPos.z + vec3f(0.0, 2.1, 4.2);
  let c = (0.55 + 0.45 * cos(hue + 3.0 * d)) * (1.0 - 0.6 * d / r);
  return vec4f(c * a, a);
}
