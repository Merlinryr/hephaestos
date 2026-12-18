#include "shading/common.wgsl"
@group(1) @binding(0) var hdr:texture_2d<f32>;
@group(1) @binding(1) var depth:texture_depth_2d;
@group(1) @binding(2) var motion:texture_2d<f32>;
@group(1) @binding(3) var history:texture_2d<f32>;
@group(1) @binding(4) var linearClamp:sampler;
@group(1) @binding(5) var<storage,read> env:Environment;
@group(1) @binding(6) var next:texture_storage_2d<rgba16float,write>;
@group(1) @binding(7) var outputImage:texture_storage_2d<rgba16float,write>;
fn yc(c:vec3f)->vec3f{return vec3f(dot(c,vec3f(.25,.5,.25)),(c.r-c.b)*.5,c.g*.5-(c.r+c.b)*.25);}
fn rgb(c:vec3f)->vec3f{return vec3f(c.x+c.y-c.z,c.x+c.z,c.x-c.y-c.z);}
// Work in bounded luma so a subpixel highlight cannot dominate a dark edge.
fn encode(c:vec3f)->vec3f {
 let v=yc(max(c,vec3f(0)));
 return v/(1+2*v.x);
}
fn decodeColor(v:vec3f)->vec3f {
 return max(rgb(v)/max(1-2*v.x,.0001),vec3f(0));
}

fn sampleHistory(uv:vec2f)->vec3f {
#if TIER_LOW
 return textureSampleLevel(history,linearClamp,uv,0).rgb;
#else
 // Five bilinear taps approximate separable Catmull-Rom without the corners.
 let p=uv*frame.outputSize-.5;
 let f=fract(p);
 let base=floor(p)+.5;
 let a=-.5*f*(1-f)*(1-f);
 let b=-.5*f*f*(1-f);
 let mid=1-a-b;
 let center=base+(f*f*(3-2*f)-a)/mid;
 let at=center/frame.outputSize;
 let c=textureSampleLevel(history,linearClamp,at,0);
 let sides=textureSampleLevel(history,linearClamp,vec2f(base.x-1,center.y)/frame.outputSize,0).rgb*a.x+
           textureSampleLevel(history,linearClamp,vec2f(base.x+2,center.y)/frame.outputSize,0).rgb*b.x;
 let ends=textureSampleLevel(history,linearClamp,vec2f(center.x,base.y-1)/frame.outputSize,0).rgb*a.y+
          textureSampleLevel(history,linearClamp,vec2f(center.x,base.y+2)/frame.outputSize,0).rgb*b.y;
 return (c.rgb*mid.x*mid.y+sides*mid.y+ends*mid.x)/(1-(a.x+b.x)*(a.y+b.y));
#endif
}
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(next)){return;}
 let uv=(vec2f(id.xy)+.5)/frame.outputSize;
 let sampleUV=uv+frame.jitter/frame.renderSize;
 let end=vec2i(frame.renderSize)-1;
 let q=clamp(vec2i(sampleUV*frame.renderSize),vec2i(0),end);
 // At silhouettes jitter alternates foreground and background. Keep depth
 // and motion from the same nearest surface (reverse Z) for history only.
 var anchor=q;
 var d=textureLoad(depth,q,0);
 for(var i=0;i<4;i++){
  let r=clamp(q+vec2i(i%2,i/2)*2-1,vec2i(0),end);
  let z=textureLoad(depth,r,0);
  if z>d {d=z;anchor=r;}
 }
 let velocity=textureLoad(motion,anchor,0).xy;
 let prev=uv-velocity;
 let nearest=textureLoad(history,clamp(vec2i(prev*frame.outputSize),vec2i(0),vec2i(frame.outputSize)-1),0);
 var c:vec3f;
 var filtered:vec3f;
 let ahead=frame.prevViewProj*vec4f(position(vec2i(frame.renderSize*.5),frame.proj[3].z/10),1);
 let continuous=ahead.w>0 && all(abs(ahead.xy)<vec2f(ahead.w));
 if env.post.x>0 && continuous && d>0 && frame.frame>0u && all(prev>vec2f(0)) && all(prev<vec2f(1)) && abs(nearest.a-d)<d*.06 {
  let phase=sampleUV*frame.renderSize-(vec2f(q)+.5);
  var current=vec3f(0);
  var mean=vec3f(0);var m2=vec3f(0);
  for(var i=0;i<9;i++){
   let offset=vec2i(i%3-1,i/3-1);
   let x=encode(textureLoad(hdr,clamp(q+offset,vec2i(0),end),0).rgb);
   let tent=max(1-abs(vec2f(offset)-phase),vec2f(0));
   let k=tent*tent*(3-2*tent);
   current+=x*k.x*k.y;
   mean+=x/9;m2+=x*x/9;
  }
  let speed=length(velocity*frame.outputSize);
  let moving=smoothstep(.02,1.5,speed);
  let sigma=sqrt(max(m2-mean*mean,vec3f(0)))*mix(1.65,1.15,moving);
  var old=nearest.rgb;
  if speed>.001 {old=sampleHistory(prev);}
  let past=clamp(old,mean-sigma,mean+sigma);
  let weight=env.post.x*mix(1.0,.68,moving);
  filtered=mix(current,past,weight);
  filtered.x=clamp(filtered.x,0,.49995);
  c=decodeColor(filtered);
 }else{
  c=textureSampleLevel(hdr,linearClamp,sampleUV,0).rgb;
  filtered=encode(c);
 }
 textureStore(next,id.xy,vec4f(filtered,d));
 textureStore(outputImage,id.xy,vec4f(c,1));
}
