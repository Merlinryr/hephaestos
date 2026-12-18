#include "shared/layout.wgsl"
#include "shared/math.wgsl"
struct Material {tint:vec4f, params:vec4f}
struct Environment { sun:vec4f, radiance:vec4f, sky:vec4f, materials:array<Material,16>, post:vec4f }
@group(0) @binding(0) var<uniform> frame: FrameUniforms;
fn position(px:vec2i,z:f32)->vec3f {
 let uv=(vec2f(px)+0.5-frame.jitter)/frame.renderSize;
 let h=frame.invViewProj*vec4f(uv*vec2f(2,-2)+vec2f(-1,1),z,1);
 return h.xyz/h.w;
}
fn decode(g:vec4u)->vec3f{return octDecode(vec2f(g.xy)/65535.0*2.0-1.0);}
fn skyAmbient(e:Environment,n:vec3f)->vec3f {
 return mix(vec3f(0.15,0.105,0.075)*clamp(e.sun.w/4,0.15,1),e.sky.rgb*0.52,n.y*0.5+0.5);
}
