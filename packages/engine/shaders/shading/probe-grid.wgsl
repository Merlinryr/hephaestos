#include "shared/layout.wgsl"
struct Volume {origin:vec4f, span:vec4f}
struct Settings {bounds:Volume, info:vec4f}
@group(1) @binding(0) var<storage,read> params:Settings;
@group(1) @binding(1) var<storage,read> instances:array<InstanceGpu>;
@group(1) @binding(2) var<storage,read> meshes:array<MeshGpu>;
#if FIT
@group(1) @binding(3) var<storage,read_write> volume:Volume;
var<workgroup> lower:array<vec3f,256>;
var<workgroup> upper:array<vec3f,256>;
#else
@group(1) @binding(3) var<storage,read> volume:Volume;
@group(1) @binding(4) var<storage,read> vertices:array<f32>;
@group(1) @binding(5) var<storage,read> indices:array<u32>;
@group(1) @binding(6) var<storage,read_write> grid:array<atomic<u32>>;
#endif

// Columns of the stored mat3x4 are rows of the affine transform.
fn basis(m:mat3x4f)->mat3x3f{return mat3x3f(m[0].xyz,m[1].xyz,m[2].xyz);}
fn extents(m:mat3x3f,h:vec3f)->vec3f{
 return h*mat3x3f(abs(m[0]),abs(m[1]),abs(m[2]));
}
#if FIT
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_index) k:u32){
 var lo=vec3f(1e30);
 var hi=-lo;
 for(var i=k;i<u32(params.info.x);i+=256){
  let inst=instances[i];
  if (inst.flags&1u)==0 || inst.mesh==0 {continue;}
  let mesh=meshes[inst.mesh];
  let p=vec4f((mesh.aabbMin+mesh.aabbMax)*.5,1)*inst.model;
  let h=extents(basis(inst.model),(mesh.aabbMax-mesh.aabbMin)*.5);
  lo=min(lo,p-h);
  hi=max(hi,p+h);
 }
 lower[k]=lo;
 upper[k]=hi;
 for(var stride=128u;stride>0;stride/=2){
  workgroupBarrier();
  if k<stride {
   lower[k]=min(lower[k],lower[k+stride]);
   upper[k]=max(upper[k],upper[k+stride]);
  }
 }
 if k==0 {
  let span=max(upper[0]-lower[0],vec3f(1)) * 1.15;
  volume=Volume(vec4f((upper[0]+lower[0]-span)*.5,0),vec4f(span,0));
  if params.bounds.span.x>0 {volume=params.bounds;}
 }
}
#else
// MeshArena vertex stride is 20 bytes. Only position is needed.
fn point(m:MeshGpu,model:mat3x4f,j:u32,base:vec3f,cell:vec3f)->vec3f{
 let i=(m.baseVertex+indices[m.firstIndex.x+j])*5;
 let local=vec4f(vertices[i],vertices[i+1],vertices[i+2],1);
 return (local*model-base)/cell;
}
fn overlapsPlane(n:vec3f,v:vec3f)->bool{
 return dot(n,v)>=-.501*dot(abs(n),vec3f(1));
}
// Conservative triangle shell. Distribute the triangle's clipped cell box over
// the instance lanes and reject cells outside the plane slab or any edge.
fn shell(m:MeshGpu,model:mat3x4f,base:vec3f,cell:vec3f,lane:u32,lanes:u32,packed:u32){
 for(var j=0u;j<m.indexCount.x;j+=3){
  let a=point(m,model,j,base,cell);
  let b=point(m,model,j+1,base,cell);
  let c=point(m,model,j+2,base,cell);
  let lo=max(vec3i(floor(min(min(a,b),c))),vec3i(0));
  let hi=min(vec3i(floor(max(max(a,b),c))),vec3i(95,63,95));
  if any(hi<lo){continue;}
  let size=vec3u(hi-lo+1);
  let n=cross(b-a,c-a);
  if dot(n,n)<1e-14 {continue;}
  let ab=cross(n,b-a);
  let bc=cross(n,c-b);
  let ca=cross(n,a-c);
  for(var k=lane;k<size.x*size.y*size.z;k+=lanes){
   let q=vec3u(lo)+vec3u(k%size.x,k/size.x%size.y,k/(size.x*size.y));
   let v=vec3f(q)+.5;
   if abs(dot(n,v-a))>.501*dot(abs(n),vec3f(1)){continue;}
   if overlapsPlane(ab,v-a) && overlapsPlane(bc,v-b) && overlapsPlane(ca,v-c){
    atomicMax(&grid[q.x+96*(q.y+64*q.z)],packed);
   }
  }
 }
}
// Eight guard cells beyond each volume face keep exterior blockers around authored interiors.
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u){
 let cell=volume.span.xyz/vec3f(80,48,80);
 let base=volume.origin.xyz-8*cell;
 let count=u32(params.info.x);
 let lanes=select(1u,64u,count<2048);
 for(var i=id.x/lanes;i<count;i+=65536/lanes){
  let inst=instances[i];
  if (inst.flags&1u)==0 || inst.mesh==0 {continue;}
  let mesh=meshes[inst.mesh];
  let p=vec4f((mesh.aabbMin+mesh.aabbMax)*.5,1)*inst.model;
  let m=basis(inst.model);
  let scale=length(m[0]);
  if scale<.000001 {continue;}
  let axes=m*(1/scale);
  let halfSize=(mesh.aabbMax-mesh.aabbMin)*.5*scale;
  let h=extents(axes,halfSize);
  let a=max(vec3i(floor((p-h-base)/cell)),vec3i(0));
  let b=min(vec3i(floor((p+h-base)/cell)),vec3i(95,63,95));
  if any(b<a){continue;}
  let size=vec3u(b-a+1);
  let pad=extents(transpose(axes),cell*.501);
  let code=inst.material>>24u;
  let slot=select(0u,code&15u,code<32u);
  let packed=0x80000000u|(slot<<24u)|(inst.material&0x00ffffffu);
  // Bound triangle work. Small repetitive details use oriented proxies.
  if size.x*size.y*size.z>512 && mesh.indexCount.x<=192 && f32(inst.mesh)!=params.info.y {
   shell(mesh,inst.model,base,cell,id.x%lanes,lanes,packed);
   continue;
  }
  for(var j=id.x%lanes;j<size.x*size.y*size.z;j+=lanes){
   let q=vec3u(a)+vec3u(j%size.x,j/size.x%size.y,j/(size.x*size.y));
   let local=axes*(base+(vec3f(q)+.5)*cell-p);
   if any(abs(local)>halfSize+pad){continue;}
   if f32(inst.mesh)==params.info.y && length(local)>halfSize.x+min(cell.x,cell.z)*.35 {continue;}
   atomicMax(&grid[q.x+96*(q.y+64*q.z)],packed);
  }
 }
}
#endif
