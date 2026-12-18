#include "shared/fullscreen.wgsl"
#if INTEGER
@group(1) @binding(1) var src:texture_2d<u32>;
@fragment fn roughness(in:Screen)->@location(0) vec4f{
 return vec4f(vec3f(f32(textureLoad(src,vec2i(in.pos.xy),0).z)/65535),1);
}
@fragment fn material(in:Screen)->@location(0) vec4f{
 return vec4f(fract(f32(textureLoad(src,vec2i(in.pos.xy),0).w)*vec3f(.235,.521,.792)),1);
}
#else
@group(1) @binding(1) var src:texture_2d<f32>;
@fragment fn albedo(in:Screen)->@location(0) vec4f{return textureLoad(src,vec2i(in.pos.xy),0);}
@fragment fn gi(in:Screen)->@location(0) vec4f{return vec4f(textureLoad(src,vec2i(in.pos.xy),0).rgb,1);}
@fragment fn samples(in:Screen)->@location(0) vec4f{
 let count=textureLoad(src,vec2i(in.pos.xy),0).a;
 return vec4f(vec3f(count/32),1);
}
@fragment fn velocity(in:Screen)->@location(0) vec4f{return vec4f(.5+textureLoad(src,vec2i(in.pos.xy),0).xy*16,0,1);}
@fragment fn shadow(in:Screen)->@location(0) vec4f{return vec4f(vec3f(textureLoad(src,vec2i(in.pos.xy),0).x),1);}
@fragment fn cascades(in:Screen)->@location(0) vec4f{
 let c=textureLoad(src,vec2i(in.pos.xy),0);
 return vec4f(fract(round(c.y*4)*vec3f(.235,.521,.792))*(.3+.7*c.x),1);
}
#endif
