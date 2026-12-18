#include "shading/common.wgsl"
@group(1) @binding(0) var<storage,read> env:Environment;
@group(1) @binding(1) var depth:texture_depth_2d;
@group(1) @binding(2) var normals:texture_2d<u32>;
@group(1) @binding(3) var surfaces:texture_2d<u32>;

fn sameSurface(q:vec2i,z:f32,n:vec3f)->bool {
 let packed=textureLoad(surfaces,q,0).x;
 let oldZ=unpack2x16float(packed&65535u).x;
 let normal=octDecode(unpack4x8snorm(packed>>16u).xy);
 return oldZ>0 && abs(oldZ-z)<=.025*z && dot(n,normal)>.93;
}

fn previousRaster(h:vec4f)->vec2f {
 return (h.xy/h.w*vec2f(.5,-.5)+.5)*frame.renderSize+env.post.zw;
}

fn previousPixel(p:vec3f,n:vec3f)->vec2i {
 let h=frame.prevViewProj*vec4f(p,1);
 if frame.frame==0u || env.post.y>0 || h.w<=0 || any(abs(h.xy)>=vec2f(h.w)) {return vec2i(-1);}
 let q=vec2i(floor(previousRaster(h)));
 if any(q<vec2i(0)) || any(q>=vec2i(frame.renderSize)) || !sameSurface(q,h.z/h.w,n) {return vec2i(-1);}
 return q;
}

// One receiver per 4x4 block, cycling through four locations on the half-size grid.
fn receiver(block:vec2i)->vec2i {
 let k=i32(frame.frame & 3u);
 return min(block*4+2*vec2i(k&1,k>>1),vec2i(frame.renderSize)-1);
}
