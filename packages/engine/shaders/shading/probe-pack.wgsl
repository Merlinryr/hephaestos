@group(1) @binding(0) var<storage,read> field:array<mat3x4f>;
@group(1) @binding(1) var<storage,read> grid:array<u32>;
@group(1) @binding(2) var atlas:texture_storage_2d<rgba16float,write>;

// Regularize sparse directions once per lighting change, never in screen space.
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;
 if i>=600 {return;}
 let p=vec3i(i32(i%10),i32(i/10%6),i32(i/60));
 var sum=mat3x4f();
 var weight=0.0;
 for(var j=0;j<27;j++){
  let b=vec3i(j%3,j/3%3,j/9)-1;
  let q=clamp(p+b,vec3i(0),vec3i(9,5,9));
  let w=select(vec3f(.22),vec3f(.56),b==vec3i(0));
  // Do not blur across a wall or import light from an occupied probe.
  var clearPath=true;
  for(var k=1;k<=8;k++){
   let v=p*8+12+(q-p)*k;
   if grid[v.x+96*(v.y+64*v.z)]!=0 {clearPath=false;break;}
  }
  if clearPath {
   sum+=field[q.x+10*q.y+60*q.z]*(w.x*w.y*w.z);
   weight+=w.x*w.y*w.z;
  }
 }
 for(var c=0;c<3;c++){
  let a=sum[c]/max(.001,weight);
  // Bound first-order ringing on surfaces facing away from a bright opening.
  let dir=a.yzw*min(1.7,.72*a.x/max(length(a.yzw),.00001));
  textureStore(atlas,vec2i(p.x+c*10,p.y+p.z*6),vec4f(a.x,dir));
 }
}
