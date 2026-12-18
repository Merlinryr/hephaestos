#include "shading/common.wgsl"
#include "shading/local_lights.wgsl"
@group(1) @binding(0) var<storage,read> env:Environment;
@group(1) @binding(1) var depth:texture_depth_2d;
@group(1) @binding(2) var normals:texture_2d<u32>;
@group(1) @binding(3) var albedo:texture_2d<f32>;
#if AO
@group(1) @binding(4) var ao:texture_2d<f32>;
#endif
#if WORLD_GI
#include "shading/probe-sample.wgsl"
#endif
#if GI
@group(1) @binding(GI_SLOT) var indirect:texture_2d<f32>;
#endif
#if SHADOWS
@group(1) @binding(VIS_SLOT) var visibility:texture_2d<f32>;
#endif
@group(1) @binding(HDR_SLOT) var hdr:texture_storage_2d<rgba16float,write>;
#if SAVE_OPAQUE
@group(1) @binding(HISTORY_SLOT) var opaque:texture_storage_2d<rgba16float,write>;
#endif
fn storeLight(q:vec2i,color:vec3f){
 textureStore(hdr,q,vec4f(color,1));
#if SAVE_OPAQUE
 textureStore(opaque,q,vec4f(color,1));
#endif
}
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(depth)){return;}
 let q=vec2i(id.xy);
 let d=textureLoad(depth,q,0);
 let p=position(q,max(d,0.000001));
 let v=normalize(frame.camPos-p);
 let l=env.sun.xyz;
 let sun=env.radiance.rgb*env.sun.w;
 let up=smoothstep(-0.15,0.02,l.y);
 let low=(1-abs(l.y))*up;
 if d==0.0{
  let horizon=mix(env.sky.rgb,env.radiance.rgb,(0.36+0.5*low*low)*up);
  let sky=mix(horizon,env.sky.rgb*vec3f(0.35,0.66,1),sqrt(clamp(-v.y,0,1)));
  let a=max(dot(-v,l),0.0);
  storeLight(q,sky+sun*(0.06*pow(a,3)*low*low+0.14*pow(a,24)+3.0*smoothstep(0.9997,0.9999,a)));return;
 }
 let g=textureLoad(normals,q,0);
 let n=decode(g);
 let mat=env.materials[g.w];
 var base=textureLoad(albedo,q,0)*vec4f(mat.tint.rgb,1);
 if mat.tint.w>0{
  let grain=fract(sin(dot(floor(p*32),vec3f(17.2,31.7,5.9)))*4375.5)-.5;
  base*=vec4f(vec3f(1+grain*mat.tint.w),1);
 }
 let h=normalize(l+v);
 let nl=max(dot(n,l),0.0);
 let nv=max(dot(n,v),0.001);
 let nh=max(dot(n,h),0.0);
 let rough=select(f32(g.z)/65535,mat.params.z,mat.params.z>0);
 let a2=pow(rough,4);
 let k=(rough+1)*(rough+1)/8;
 let f0=mix(vec3f(0.04),base.rgb,mat.params.x);
 let f=f0+(1-f0)*pow(1-clamp(dot(v,h),0,1),5);
 let denom=nh*nh*(a2-1)+1;
 let spec=f*a2/(4*denom*denom*mix(nv,1.0,k)*mix(nl,1.0,k));
 var vis=1.0;
#if SHADOWS
 vis=textureLoad(visibility,q,0).x;
#endif
#if GI
 var ambient=textureLoad(indirect,q,0).rgb;
#else
 var ambient=skyAmbient(env,n);
#if WORLD_GI
 ambient=sampleField(p,n,ambient);
#endif
#endif
#if AO
#if WORLD_GI
 // The filtered field cannot resolve sub-cell contact occlusion.
 ambient*=mix(1.0,textureLoad(ao,q,0).x,0.78);
#else
 ambient*=mix(1.0,textureLoad(ao,q,0).x,0.2);
#endif
#endif
 let diffuse=base.rgb*(1-mat.params.x);
 let color=diffuse*ambient*base.a+sun*nl*vis*((1-f)*diffuse+spec)/3.141593+base.rgb*mat.params.y+localLights(p,n,v);
 storeLight(q,color);
}
