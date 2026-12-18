@group(1) @binding(GI_SLOT) var field:texture_2d<f32>;
@group(1) @binding(LINEAR_SLOT) var linearField:sampler;

struct Volume {origin:vec4f, span:vec4f}
@group(1) @binding(VOLUME_SLOT) var<storage,read> volume:Volume;
fn sliceLight(uv:vec2f,n:vec3f)->vec3f{
 let r=textureSampleLevel(field,linearField,uv,0);
 let g=textureSampleLevel(field,linearField,uv+vec2f(1.0/3,0),0);
 let b=textureSampleLevel(field,linearField,uv+vec2f(2.0/3,0),0);
 return vec4f(1,n)*mat3x4f(r,g,b);
}
fn sampleField(p:vec3f,n:vec3f,sky:vec3f)->vec3f{
 let u=(p-volume.origin.xyz)/volume.span.xyz+n*.46/vec3f(10,6,10);
 let fade=smoothstep(-.045,.0,min(min(min(u.x,u.y),u.z),1-max(max(u.x,u.y),u.z)));
 if fade==0 {return sky;}
 let g=clamp(u*vec3f(10,6,10),vec3f(.5),vec3f(9.5,5.5,9.499));
 let uv=(g.xy+vec2f(0,6*floor(g.z-.5)))/vec2f(30,60);
 let l=mix(sliceLight(uv,n),sliceLight(uv+vec2f(0,.1),n),fract(g.z-.5));
 return mix(sky,l+sky*.08,fade);
}
