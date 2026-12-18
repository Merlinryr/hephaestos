#include "shading/common.wgsl"
@group(1) @binding(0) var depth:texture_depth_2d;
@group(1) @binding(1) var normals:texture_2d<u32>;
@group(1) @binding(2) var halfAO:texture_2d<f32>;
@group(1) @binding(3) var result:texture_storage_2d<rgba8unorm,write>;

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(result)){return;}
 let q=vec2i(id.xy);
 let d=textureLoad(depth,q,0);
 if d==0 {textureStore(result,q,vec4f(1));return;}
 let n=decode(textureLoad(normals,q,0));
 var sum=0.0;
 var weight=0.0;
 for(var y=-1;y<=1;y++){
  for(var x=-1;x<=1;x++){
   let r=q/2+vec2i(x,y);
   if any(r<vec2i(0)) || any(r>=vec2i(textureDimensions(halfAO))) {continue;}
   let s=textureLoad(halfAO,r,0);
   let delta=vec2f(r*2-q);
   let spatial=1.0/(1+dot(delta,delta));
   let w=spatial*smoothstep(.8,1,dot(n,octDecode(s.zw)))*(1-smoothstep(.01,.08,abs(s.y-d)/d));
   sum+=w*s.x;
   weight+=w;
  }
 }
 textureStore(result,q,vec4f(select(1.0,sum/max(weight,EPS),weight>EPS)));
}
