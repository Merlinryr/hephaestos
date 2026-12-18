#include "shading/common.wgsl"
#include "shadows/cascade.wgsl"
// R3: receiver depth bias in texels (plus slope bias from the environment), PCF edge margin, PCSS penumbra range in texels.
const DEPTH_BIAS=.18;
const EDGE_TEXELS=10.0;
const PENUMBRA=vec2f(.85,4);
// R6: contact march start offset, step and the thickness window (view-space metres).
const CONTACT_OFFSET=.012;
const CONTACT_STEP=.048;
const CONTACT_THICKNESS=vec2f(.025,.12);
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
  let c=sunCoord(m,p+n*texel*(env.radiance.w+slope),EDGE_TEXELS);
  if c.w==0 {continue;}
  let uv=c.xy*vec2f(.5,-.5)+.5;
  let center=uv*res;
  let scale=length(vec3f(m[0].z,m[1].z,m[2].z));
  let z=c.z+texel*scale*(DEPTH_BIAS+env.sky.w*slope);
  var blockers=0.0;
  var gap=0.0;
  for(var j=0;j<4;j++){
    let b=textureLoad(maps,vec2i(center+disk(j,4,phase)*3),i,0);
    if b>z {blockers+=1;gap+=b-z;}
  }
  let radius=clamp(PENUMBRA.x+.025*gap/(max(blockers,1)*scale*texel),PENUMBRA.x,PENUMBRA.y);
#if TIER_LOW
  let taps=4;
#else
  let taps=12;
#endif
  var s=0.0;
  for(var j=0;j<taps;j++){
#if WORLD_GI
    // Compare before interpolation. Gather order is lower left, lower right, upper right, upper left.
    let at=center+disk(j,taps,phase)*radius;
    let f=fract(at-.5);
    let z4=textureGather(maps,linearClamp,at/res,i);
    let v=select(vec4f(0),vec4f(1),z4<=vec4f(z));
    s+=mix(mix(v.w,v.z,f.x),mix(v.x,v.y,f.x),f.y);
#else
    let b=textureLoad(maps,vec2i(center+disk(j,taps,phase)*radius),i,0);
    s+=select(0.0,1.0,b<=z);
#endif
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
#if WORLD_GI
 let phase=.37;
#else
 let phase=fract(52.982*fract(dot(vec2f(q),vec2f(.06711056,.00583715)))+select(0.0,f32(frame.frame%16u)*.618,any(frame.jitter!=vec2f(0))))*6.283;
#endif
 if d>0 && dot(n,env.sun.xyz)>0{
  let p=position(q,d);
  r=shadow(p,n,phase);
#if CONTACT
  for(var j=1;j<=4;j++){
   let c=frame.viewProj*vec4f(p+n*CONTACT_OFFSET+env.sun.xyz*(f32(j)+.4*sin(phase))*CONTACT_STEP,1);
   let t=c.xy/c.w*vec2f(.5,-.5)+.5+frame.jitter/frame.renderSize;
   if c.w<=0 || any(t<=vec2f(0)) || any(t>=vec2f(1)){break;}
   let z=textureGather(depth,linearClamp,t);
   let a=max(max(z.x,z.y),max(z.z,z.w));
   let b=min(min(z.x,z.y),min(z.z,z.w));
   if a>c.z/max(c.w-CONTACT_THICKNESS.x,.001) && b<c.z/max(c.w-CONTACT_THICKNESS.y,.001){r.x*=.45;break;}
  }
#endif
  let prev=uv-textureLoad(velocity,q,0).xy+(env.post.zw-frame.jitter)/frame.renderSize;
  let old=textureSampleLevel(history,linearClamp,prev,0);
  let width=sqrt(max(0.0,r.x*(1-r.x)))*1.5/r.z;
  if frame.frame>0u && abs(old.y-d)<d*.025 && all(prev>vec2f(0)) && all(prev<vec2f(1)){
   r.x=mix(r.x,clamp(old.x,r.x-width,r.x+width),.78);
  }
 }
 textureStore(next,q,vec4f(r.x,d,0,0));
 textureStore(vis,q,vec4f(r.xy,0,1));
}
