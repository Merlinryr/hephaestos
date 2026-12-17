#include "shading/common.wgsl"
@group(1) @binding(0) var<storage,read> env:Environment;
@group(1) @binding(1) var depth:texture_depth_2d;
@group(1) @binding(2) var normals:texture_2d<u32>;
@group(1) @binding(3) var velocity:texture_2d<f32>;
@group(1) @binding(4) var<storage,read> views:array<mat4x4f>;
@group(1) @binding(5) var maps:texture_depth_2d_array;
@group(1) @binding(6) var history:texture_2d<f32>;
@group(1) @binding(7) var linearClamp:sampler;
@group(1) @binding(8) var vis:texture_storage_2d<rgba8unorm,write>;
@group(1) @binding(9) var next:texture_storage_2d<rgba16float,write>;

fn disk(i:i32,count:i32,angle:f32)->vec2f{
 let theta=angle+f32(i)*2.39996;
 return vec2f(cos(theta),sin(theta))*sqrt((f32(i)+.5)/f32(count));
}
fn shadow(p:vec3f,n:vec3f,phase:f32)->vec3f{
 let res=f32(MAP_SIZE);
 for(var i=0;i<CASCADE_COUNT;i++){
  let m=views[i];
  let texel=2/(length(vec3f(m[0].x,m[1].x,m[2].x))*res);
  let slope=1-clamp(dot(n,env.sun.xyz),0,1);
  let c=m*vec4f(p+n*texel*(env.radiance.w+slope),1);
  let uv=c.xy*vec2f(.5,-.5)+.5;
  if any(abs(c.xy)>vec2f(1-10/res)) || c.z<0 || c.z>1 {continue;}
  let center=uv*res;
  let scale=length(vec3f(m[0].z,m[1].z,m[2].z));
  let z=c.z+texel*scale*(.18+env.sky.w*slope);
  var blockers=0.0;
  var gap=0.0;
  for(var j=0;j<4;j++){
    let b=textureLoad(maps,vec2i(center+disk(j,4,phase)*3),i,0);
    if b>z {blockers+=1;gap+=b-z;}
  }
  let radius=clamp(.85+.025*gap/(max(blockers,1)*scale*texel),.85,4);
#if TIER_LOW
  let taps=4;
#else
  let taps=12;
#endif
  var s=0.0;
  for(var j=0;j<taps;j++){
    let b=textureLoad(maps,vec2i(center+disk(j,taps,phase)*radius),i,0);
    s+=select(0.0,1.0,b<=z);
  }
  return vec3f(s/f32(taps),f32(i+1)/4,radius);
 }
 return vec3f(1,0,1);
}
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(depth)){return;}
 let q=vec2i(id.xy);
 let d=textureLoad(depth,q,0);
 let uv=(vec2f(q)+.5)/frame.renderSize;
 let n=decode(textureLoad(normals,q,0));
 var r=vec3f(1,0,1);
 let phase=fract(52.982*fract(dot(vec2f(q),vec2f(.06711056,.00583715)))+select(0.0,f32(frame.frame%16u)*.618,any(frame.jitter!=vec2f(0))))*6.283;
 if d>0 && dot(n,env.sun.xyz)>0{
  let p=position(q,d);
  r=shadow(p,n,phase);
#if CONTACT
  for(var j=1;j<=4;j++){
   let c=frame.viewProj*vec4f(p+n*.012+env.sun.xyz*(f32(j)+.4*sin(phase))*.048,1);
   let t=c.xy/c.w*vec2f(.5,-.5)+.5+frame.jitter/frame.renderSize;
   if c.w<=0 || any(t<=vec2f(0)) || any(t>=vec2f(1)){break;}
   let z=textureGather(depth,linearClamp,t);
   let a=max(max(z.x,z.y),max(z.z,z.w));
   let b=min(min(z.x,z.y),min(z.z,z.w));
   if a>c.z/max(c.w-.025,.001) && b<c.z/max(c.w-.12,.001){r.x*=.45;break;}
  }
#endif
  let prev=uv-textureLoad(velocity,q,0).xy;
  let old=textureSampleLevel(history,linearClamp,prev,0);
  let width=sqrt(max(0.0,r.x*(1-r.x)))*1.5/r.z;
  if frame.frame>0u && abs(old.y-d)<d*.025 && all(prev>vec2f(0)) && all(prev<vec2f(1)){
   r.x=mix(r.x,clamp(old.x,r.x-width,r.x+width),.78);
  }
 }
 textureStore(next,q,vec4f(r.x,d,0,0));
 textureStore(vis,q,vec4f(r.xy,0,1));
}
