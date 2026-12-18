#include "shading/gi-common.wgsl"
@group(1) @binding(4) var lighting:texture_2d<f32>;
@group(1) @binding(5) var red:texture_storage_2d<rgba16float,write>;
@group(1) @binding(6) var green:texture_storage_2d<rgba16float,write>;
@group(1) @binding(7) var blue:texture_storage_2d<rgba16float,write>;

// Stratify azimuth and elevation independently within each 4x4 ray tile.
fn cosineRay(q:vec2u,n:vec3f)->vec3f {
 let tile=q/4u;
 var key=tile.x*0x9e3779b9u+tile.y*0x85ebca6bu;
 key=(key^(key>>16u))*0x7feb352du;
 key=key^(key>>15u);
 let shift=vec2f(vec2u(key&65535u,key>>16u))/65536;
 let ij=vec2f((q+2u*q.yx)%4u);
 let u=fract(shift+(ij*4+ij.yx)/16+f32(frame.frame%4096u)*vec2f(.754877666,.569840296));
 let a=TAU*u.x;
 let axis=select(vec3f(0,1,0),vec3f(1,0,0),abs(n.y)>.95);
 let t=normalize(cross(axis,n));
 return sqrt(1-u.y)*n+sqrt(u.y)*(cos(a)*t+sin(a)*cross(n,t));
}

fn pixel(h:vec4f)->vec2i {
 return vec2i(floor((h.xy/h.w*vec2f(.5,-.5)+.5)*frame.renderSize+frame.jitter));
}

fn trace(p:vec3f,n:vec3f,w:vec3f)->vec3f {
 let fallback=skyAmbient(env,n);
 if frame.frame==0u || env.post.y>0 {return fallback;}
 let start=frame.viewProj*vec4f(p+n*.012,1);
 let stepClip=frame.viewProj*vec4f(w,0);
 var lo=0.0;
 for(var i=1;i<=24;i++){
  var hi=.016*f32(i)+.012*f32(i*i);
  let h=start+stepClip*hi;
  if h.w<=0 || any(abs(h.xy)>=vec2f(h.w)) {break;}
  let q=pixel(h);
  if any(q<vec2i(0)) || any(q>=vec2i(frame.renderSize)) {break;}
  let z=textureLoad(depth,q,0);
  if z<=h.z/h.w {lo=hi;continue;}
  // Refine the first reverse-Z crossing, rejecting silhouette jumps.
  for(var j=0;j<4;j++){
   let mid=(lo+hi)*.5;
   let m=start+stepClip*mid;
   if textureLoad(depth,pixel(m),0)>m.z/m.w {hi=mid;} else {lo=mid;}
  }
  let hit=start+stepClip*hi;
  let r=pixel(hit);
  if any(r<vec2i(0)) || any(r>=vec2i(frame.renderSize)) {break;}
  let d=textureLoad(depth,r,0);
  if d==0 || abs(hit.w-frame.proj[3].z/d)>.035+.025*hi {break;}
  let normal=decode(textureLoad(normals,r,0));
  if dot(normal,w)>=-.01 {break;}
  let old=previousPixel(position(r,d),normal);
  if old.x<0 {break;}
  let radiance=max(textureLoad(lighting,old,0).rgb,vec3f(0));
  return radiance*min(.94,4.0/max(.001,max(radiance.x,max(radiance.y,radiance.z))));
 }
 return fallback;
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(red)){return;}
 let q=receiver(vec2i(id.xy));
 let d=textureLoad(depth,q,0);
 var basis=vec4f(0);
 var light=vec3f(0);
 if d>0 {
  let n=decode(textureLoad(normals,q,0));
  let w=cosineRay(id.xy,n);
  light=trace(position(q,d),n,w);
  // L1 clamped-cosine convolution, normalized for the sampled receiver.
  basis=vec4f(1,2*w)/(1+2*dot(n,w));
 }
 textureStore(red,id.xy,basis*light.r);
 textureStore(green,id.xy,basis*light.g);
 textureStore(blue,id.xy,basis*light.b);
}
