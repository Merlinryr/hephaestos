#include "shading/gi-weight.wgsl"
@group(1) @binding(0) var src:texture_2d<f32>;
@group(1) @binding(1) var guides:texture_2d<f32>;
@group(1) @binding(2) var filtered:texture_storage_2d<rgba16float,write>;
@group(1) @binding(3) var history:texture_storage_2d<rgba16float,write>;

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(filtered)){return;}
 let q=vec2i(id.xy);
 let a=textureLoad(guides,q,0);
 let c=textureLoad(src,q,0);
 var total=1.0;
 var sum=c.rgb;
 // Interleave near and wide taps. Broad flat patches can share many more
 // rays than creases, and fresh disocclusions need the widest support.
 let radius=select(3,5,c.a<8);
 let stepSize=select(radius,radius-1,(frame.frame&1u)!=0u);
 for(var i=0;i<9;i++){
  if i==4 {continue;}
  let axis=vec2i(i%3-1,i/3-1);
  let wide=((i32(frame.frame>>1u)+i)&1)==0;
  let r=q+select(1,stepSize,wide)*axis;
  if any(r<vec2i(0)) || any(r>=vec2i(textureDimensions(src))) {continue;}
  let w=similarity(a,textureLoad(guides,r,0))/(1+.06*c.a);
  sum+=w*textureLoad(src,r,0).rgb;
  total+=w;
 }
 let outColor=vec4f(sum/total,c.a);
 textureStore(filtered,q,outColor);
 textureStore(history,q,outColor);
}
