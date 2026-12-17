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
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if any(id.xy>=textureDimensions(next)){return;}
 let uv=(vec2f(id.xy)+.5)/frame.outputSize;
 let sampleUV=uv+frame.jitter/frame.renderSize;
 let end=vec2i(frame.renderSize)-1;
 let q=clamp(vec2i(sampleUV*frame.renderSize),vec2i(0),end);
 let d=textureLoad(depth,q,0);
 let prev=uv-textureLoad(motion,q,0).xy;
 let old=textureSampleLevel(history,linearClamp,prev,0);
 var c=textureSampleLevel(hdr,linearClamp,sampleUV,0).rgb;
 let ahead=frame.prevViewProj*vec4f(position(vec2i(frame.renderSize*.5),frame.proj[3].z/10),1);
 let continuous=ahead.w>0 && all(abs(ahead.xy)<vec2f(ahead.w));
 if continuous && d>0 && frame.frame>0u && all(prev>vec2f(0)) && all(prev<vec2f(1)) && abs(old.a-d)<d*.06 {
  var mean=vec3f(0);var m2=vec3f(0);
  for(var i=0;i<9;i++){
   let x=yc(textureLoad(hdr,clamp(q+vec2i(i%3-1,i/3-1),vec2i(0),end),0).rgb);
   mean+=x/9;m2+=x*x/9;
  }
  let sigma=sqrt(abs(m2-mean*mean))*1.2;
  c=mix(c,rgb(clamp(yc(old.rgb),mean-sigma,mean+sigma)),env.post.x);
 }
 textureStore(next,id.xy,vec4f(c,d));
 textureStore(outputImage,id.xy,vec4f(c,1));
}
