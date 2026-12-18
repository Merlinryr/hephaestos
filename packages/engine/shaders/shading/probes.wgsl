#include "shading/common.wgsl"
#include "shared/color.wgsl"
struct Volume {origin:vec4f, span:vec4f}
@group(1) @binding(0) var<storage,read> env:Environment;
@group(1) @binding(1) var<storage,read> volume:Volume;
@group(1) @binding(2) var<storage,read> grid:array<u32>;
#if MERGE
@group(1) @binding(3) var<storage,read> distant:array<vec4f>;
#endif
@group(1) @binding(OUT_SLOT) var<storage,read_write> result:array<vec4f>;
struct Hit {t:f32, n:vec3f, color:u32}

// Traverse cell boundaries in world distance. Zero components never win the next-axis test.
fn trace(o:vec3f,d:vec3f,end:f32)->Hit{
 let cell=volume.span.xyz/vec3f(80,48,80);
 let f=(o-volume.origin.xyz)/cell+8;
 var q=vec3i(floor(f));
 let stepDir=vec3i(sign(d));
 let dt=cell/max(abs(d),vec3f(1e-8));
 var edge=select(fract(f),1-fract(f),d>vec3f(0))*dt;
 edge=select(edge,vec3f(1e30),stepDir==vec3i(0));
 var t=0.0;
 var n=-d;
 for(var j=0;j<256;j++){
  if any(q<vec3i(0)) || any(q>=vec3i(96,64,96)) || t>=end {break;}
  let color=grid[q.x+96*(q.y+64*q.z)];
  if color!=0 {return Hit(t,n,color);}
  let k=select(select(2u,1u,edge.y<edge.z),0u,edge.x<=min(edge.y,edge.z));
  t=edge[k];
  edge[k]+=dt[k];
  q[k]+=stepDir[k];
  n=vec3f(0);
  n[k]=-f32(stepDir[k]);
 }
 return Hit(end,vec3f(0),0u);
}
fn bounce(o:vec3f,d:vec3f,h:Hit)->vec3f{
 if h.t==0 {return vec3f(0);}
 let nl=max(0,dot(h.n,env.sun.xyz));
 let cell=volume.span.xyz/vec3f(80,48,80);
 let start=o+d*h.t+h.n*cell*.02;
 var incoming=skyAmbient(env,h.n)*.45;
 if nl>0 && trace(start,env.sun.xyz,length(volume.span.xyz)*2).color==0 {
  incoming+=env.radiance.rgb*env.sun.w*nl/PI;
 }
 let mat=env.materials[(h.color>>24u)&15u];
 let diffuse=srgbDecode(unpack4x8unorm(h.color).rgb)*mat.tint.rgb;
 return diffuse*(incoming*(1-mat.params.x)+mat.params.y);
}
// Equal solid angle cells in azimuth and height. Four far samples per near direction.
fn direction(k:u32,offset:vec2f)->vec3f{
 let uv=(vec2f(f32(k%8),f32(k/8))+offset)/8;
 let y=2*uv.y-1;
 let r=sqrt(1-y*y);
 let a=TAU*(uv.x+floor(f32(k)/8)*.047);
 return vec3f(r*cos(a),y,r*sin(a));
}
#if MERGE
// Each group shares the same eight coarse neighbors. Test the segment once per
// neighbor so that a far ray cannot enter the merge through a separating wall.
var<workgroup> source:array<u32,8>;
var<workgroup> weight:array<f32,8>;
fn connectFar(u:vec3f,p:vec3f,i:u32){
 let dims=vec3f(5,3,5);
 let g=clamp(u*dims-.5,vec3f(0),dims-1.001);
 let b=(vec3u(i)>>vec3u(0,1,2))&vec3u(1);
 let t=mix(1-fract(g),fract(g),vec3f(b));
 let j=vec3u(g)+b;
 let delta=((vec3f(j)+.5)/dims-u)*volume.span.xyz;
 source[i]=(j.x+5*j.y+15*j.z)*64;
 let blocked=trace(p,normalize(delta),length(delta)).color!=0;
 weight[i]=select(t.x*t.y*t.z,0.0,blocked);
}
fn mergeFar(k:u32)->vec4f{
 var sum=vec4f(0);
 for(var i=0u;i<8;i++){
  sum+=distant[source[i]+k]*weight[i];
 }
 return sum;
}
#endif
var<workgroup> coeff:array<mat3x4f,64>;
@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) k:u32){
 let i=group.x;
#if FAR
 let u=(vec3f(vec3u(i%5,i/5%3,i/15))+.5)/vec3f(5,3,5);
#else
 let u=(vec3f(vec3u(i%10,i/10%6,i/60))+.5)/vec3f(10,6,10);
#endif
 let p=volume.origin.xyz+u*volume.span.xyz;
 let reach=length(volume.span.xyz)*2;
 let split=reach*.09;
#if FAR
 var sum=vec4f(0);
#if TIER_LOW
 let samples=2u;
#else
 let samples=4u;
#endif
 for(var j=0u;j<samples;j++){
  let child=select(j,(3*j)^(k&1u),samples==2u);
  let d=direction(k,vec2f(f32(child%2),f32(child/2))*.5+.25);
  let h=trace(p,d,reach);
  if h.t<split {continue;}
  var l=skyAmbient(env,d);
  if h.color!=0 {l=bounce(p,d,h);}
  sum+=vec4f(l,1);
 }
 result[i*64+k]=sum/f32(samples);
#else
 let d=direction(k,vec2f(.5));
#if MERGE
 if k<8 {connectFar(u,p,k);}
 workgroupBarrier();
 let h=trace(p,d,split);
 var l=vec3f(0);
 if h.t<split {l=bounce(p,d,h);}
 else {
  let far=mergeFar(k);
  if far.w>.2 {l=far.rgb/far.w;}
  else {
   let hit=trace(p,d,reach);
   l=skyAmbient(env,d);
   if hit.color!=0 {l=bounce(p,d,hit);}
  }
 }
#else
 let h=trace(p,d,reach);
 var l=skyAmbient(env,d);
 if h.color!=0 {l=bounce(p,d,h);}
#endif
 let sh=vec4f(1,d)/64;
 coeff[k]=mat3x4f(sh*l.r,sh*l.g,sh*l.b);
 for(var stride=32u;stride>0;stride/=2){
  workgroupBarrier();
  if k<stride {coeff[k]=coeff[k]+coeff[k+stride];}
 }
 if k==0 {for(var j=0u;j<3;j++){result[i*3+j]=coeff[0][j];}}
#endif
}
