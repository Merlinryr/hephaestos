#include "shading/common.wgsl"
@group(1) @binding(0) var depth:texture_depth_2d;
@group(1) @binding(1) var normals:texture_2d<u32>;
@group(1) @binding(2) var result:texture_storage_2d<rgba16float,write>;

const RADIUS = 0.55;

// Signed horizon angle from the view ray, fading distant samples to the tangent plane.
fn horizon(q:vec2i,p:vec3f,v:vec3f,stepPx:vec2f,limit:f32)->f32 {
 let baseline=cos(limit);
 var best=baseline;
 for(var i=1;i<=5;i++){
  let r=q+vec2i(round(stepPx*f32(i*i)));
  if any(r<vec2i(0)) || any(r>=vec2i(textureDimensions(depth))) {break;}
  let d=textureLoad(depth,r,0);
  if d==0 || all(r==q) {continue;}
  let delta=position(r,d)-p;
  let dist=length(delta);
  let cosine=dot(v,delta)/max(dist,EPS);
  best=max(best,mix(cosine,baseline,smoothstep(0.1,RADIUS,dist)));
 }
 return acos(clamp(best,-1,1));
}

// Integral of cos(h - n) * abs(sin(h)) on both sides of the slice.
fn arc(h:f32,n:f32)->f32 {
 return (cos(n)+2*h*sin(n)-cos(2*h-n))*0.25;
}

@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(result)){return;}
 let q=vec2i(id.xy)*2;
 let d=textureLoad(depth,q,0);
 if d==0 {textureStore(result,id.xy,vec4f(1,0,0,0));return;}
 let p=position(q,d);
 let v=normalize(frame.camPos-p);
 let normal=decode(textureLoad(normals,q,0));
 let dx=position(q+vec2i(1,0),d)-p;
 let dy=position(q+vec2i(0,1),d)-p;
 let radiusPx=clamp(RADIUS/max(length(dx),EPS),4,64);
 var visibility=0.0;
 var openSky=0.0;
 let phase=fract(dot(vec2f(id.xy),vec2f(.754878,.56984)));
 for(var i=0;i<3;i++){
  let a=(f32(i)+phase)*PI/3;
  let dir=vec2f(cos(a),sin(a));
  let axis=dir.x*dx+dir.y*dy;
  let tangent=normalize(axis-v*dot(v,axis));
  let projected=vec2f(max(dot(normal,v),EPS),dot(normal,tangent));
  let n=atan2(projected.y,projected.x);
  let stepPx=dir*radiusPx/25;
  let left=-horizon(q,p,v,-stepPx,HALF_PI-n);
  let right=horizon(q,p,v,stepPx,HALF_PI+n);
  visibility+=length(projected)*(arc(left,n)+arc(right,n));
  openSky+=length(projected)*(cos(n)+n*sin(n));
 }
 textureStore(result,id.xy,vec4f(clamp(visibility/max(openSky,EPS),0,1),d,octEncode(normal)));
}
