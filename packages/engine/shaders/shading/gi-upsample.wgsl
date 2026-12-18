#include "shading/gi-weight.wgsl"
@group(1) @binding(0) var<storage,read> env:Environment;
@group(1) @binding(1) var depth:texture_depth_2d;
@group(1) @binding(2) var normals:texture_2d<u32>;
@group(1) @binding(3) var filtered:texture_2d<f32>;
@group(1) @binding(4) var guides:texture_2d<f32>;
@group(1) @binding(5) var ao:texture_2d<f32>;
@group(1) @binding(6) var diffuse:texture_storage_2d<rgba16float,write>;
@group(1) @binding(7) var surface:texture_storage_2d<r32uint,write>;

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(diffuse)){return;}
 let q=vec2i(id.xy);
 let d=textureLoad(depth,q,0);
 let n=decode(textureLoad(normals,q,0));
 let a=vec4f(textureLoad(ao,q,0).x,d,octEncode(n));
 let packed=pack2x16float(vec2f(d,0))|(pack4x8snorm(vec4f(a.zw,0,0))<<16u);
 textureStore(surface,q,vec4u(packed));
 if d==0 {textureStore(diffuse,q,vec4f(0));return;}
 var total=0.0;
 var sum=vec4f(0);
 for(var i=0;i<4;i++){
  let r=q/2+vec2i(i%2,i/2);
  if any(r>=vec2i(textureDimensions(filtered))) {continue;}
  let delta=abs(q-r*2);
  let w=f32((2-delta.x)*(2-delta.y))*similarity(a,textureLoad(guides,r,0));
  total+=w;
  sum+=w*textureLoad(filtered,r,0);
 }
 textureStore(diffuse,q,select(vec4f(skyAmbient(env,n),0),sum/max(total,EPS),total>.001));
}
