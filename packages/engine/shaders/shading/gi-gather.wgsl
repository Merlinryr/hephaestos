#include "shading/gi-common.wgsl"
@group(1) @binding(4) var red:texture_2d<f32>;
@group(1) @binding(5) var green:texture_2d<f32>;
@group(1) @binding(6) var blue:texture_2d<f32>;
@group(1) @binding(7) var history:texture_2d<f32>;
@group(1) @binding(8) var guides:texture_2d<f32>;
@group(1) @binding(9) var accumulated:texture_storage_2d<rgba16float,write>;

fn reproject(p:vec3f,n:vec3f)->vec4f {
 let h=frame.prevViewProj*vec4f(p,1);
 if frame.frame==0u || env.post.y>0 || h.w<=0 || any(abs(h.xy)>=vec2f(h.w)) {return vec4f(0);}
 let xy=(previousRaster(h)-.5)*.5;
 let z=h.z/h.w;
 var sum=vec4f(0);
 var total=0.0;
 for(var i=0;i<4;i++){
  let r=vec2i(floor(xy))+vec2i(i%2,i/2);
  if any(r<vec2i(0)) || any(r>=vec2i(textureDimensions(history))) {continue;}
  if !sameSurface(r*2,z,n) {continue;}
  let f=1-abs(xy-vec2f(r));
  let w=f.x*f.y;
  sum+=textureLoad(history,r,0)*w;
  total+=w;
 }
 return select(vec4f(0),sum/max(total,EPS),total>.1);
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(accumulated)){return;}
 let q=vec2i(id.xy)*2;
 let guide=textureLoad(guides,id.xy,0);
 if guide.y==0 {textureStore(accumulated,id.xy,vec4f(0));return;}
 let p=position(q,guide.y);
 let n=octDecode(guide.zw);
 let sh=vec4f(1,n);
 let center=q/4;
 let far=select(vec2i(1),vec2i(-1),q>=receiver(center));
 var sum=vec3f(0);
 var total=0.0;
 for(var i=0;i<9;i++){
  let offset=vec2i(i%3-1,i/3-1);
  let b=center+offset;
  if all(offset==far) || any(b<vec2i(0)) || any(b>=vec2i(textureDimensions(red))) {continue;}
  let r=receiver(b);
  let d=textureLoad(depth,r,0);
  if d==0 {continue;}
  let normal=decode(textureLoad(normals,r,0));
  let delta=vec2f(q-r);
  let distance=abs(dot(position(r,d)-p,n));
  let weight=smoothstep(.55,.98,dot(normal,n))*(1-smoothstep(.015,.12,distance))/(1+.08*dot(delta,delta));
  let c=vec3f(dot(textureLoad(red,b,0),sh),dot(textureLoad(green,b,0),sh),dot(textureLoad(blue,b,0),sh));
  sum+=max(c,vec3f(0))*weight;
  total+=weight;
 }
 let old=reproject(p,n);
 var c=skyAmbient(env,n);
 var count=0.0;
 if total>.001 {
  count=min(old.a+1,32.0);
  c=mix(old.rgb,sum/total,1/count);
 } else if old.a>0 {
  c=old.rgb;
  count=max(old.a-1,0.0);
 }
 textureStore(accumulated,id.xy,vec4f(c,count));
}
