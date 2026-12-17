#include "shading/common.wgsl"
@group(1) @binding(0) var<storage,read> bounds:vec2u;
@group(1) @binding(1) var<storage,read> env:Environment;
@group(1) @binding(2) var<storage,read_write> matrices:array<mat4x4f>;
@compute @workgroup_size(1)
fn main(){
 let l=env.sun.xyz;
 let x=normalize(cross(vec3f(0,1,0),l));
 let y=cross(l,x);
 let near=frame.proj[3].z;
 let a=near/max(bitcast<f32>(bounds.x),near/1000);
 let b=max(a+1,near/max(select(1.0,bitcast<f32>(~bounds.y),bounds.y!=0u),near/1000));
 let forward=-vec3f(frame.view[0].z,frame.view[1].z,frame.view[2].z);
 let slopes=1/vec2f(frame.proj[0].x,frame.proj[1].y);
 var start=a;
 for(var i=0u;i<u32(CASCADE_COUNT);i++){
  let t=f32(i+1u)/f32(CASCADE_COUNT);
  let stop=mix(mix(a,b,t),a*pow(b/a,t),0.72);
  let center=frame.camPos+forward*((start+stop)*0.5);
  let radius=ceil(4.0*length(vec3f(stop*slopes,(stop-start)*0.5))*1.07)*0.25;
  let halfRes=f32(MAP_SIZE)*0.5;
  let origin=round(vec2f(dot(x,center),dot(y,center))*halfRes/radius)/halfRes;
  let span=2*radius+100;
  matrices[i]=transpose(mat4x4f(vec4f(x/radius,-origin.x),vec4f(y/radius,-origin.y),vec4f(l/span,(radius-dot(l,center))/span),vec4f(0,0,0,1)));
  start=stop;
 }
}
