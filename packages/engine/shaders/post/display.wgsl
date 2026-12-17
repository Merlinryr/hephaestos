#include "shared/fullscreen.wgsl"
#include "shared/color.wgsl"
@group(1) @binding(0) var linearClamp:sampler;
@group(1) @binding(1) var hdr:texture_2d<f32>;
@fragment fn display(in:Screen)->@location(0) vec4f{
 let c=textureSample(hdr,linearClamp,in.uv).rgb*EXPOSURE;
 let inset=mat3x3f(vec3f(.84248,.04232,.04238),vec3f(.07843,.87847,.07843),vec3f(.07922,.07917,.87914));
 let outset=mat3x3f(vec3f(1.19688,-.0529,-.05297),vec3f(-.09802,1.1519,-.09804),vec3f(-.09903,-.09896,1.15107));
 let x=clamp((log2(max(inset*c,vec3f(0.00001)))+12.47393)/16.5,vec3f(0),vec3f(1));
 let y=x*x;
 let curve=15.5*y*y*y-40.14*y*y*x+31.96*y*y-6.868*y*x+0.4298*y+0.1191*x-0.00232;
 return vec4f(srgbEncode(pow(max(outset*curve,vec3f(0)),vec3f(2.2))),1);
}
