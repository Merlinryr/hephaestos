@group(1) @binding(0) var depth:texture_depth_2d;
@group(1) @binding(1) var<storage,read_write> bounds:array<atomic<u32>,2>;
var<workgroup> nearZ:atomic<u32>;
var<workgroup> farZ:atomic<u32>;
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) i:u32){
 if all(id.xy<textureDimensions(depth)){
  let z=bitcast<u32>(textureLoad(depth,id.xy,0));
  if z>0u {atomicMax(&nearZ,z);atomicMax(&farZ,~z);}
 }
 workgroupBarrier();
 if i==0u {atomicMax(&bounds[0],atomicLoad(&nearZ));atomicMax(&bounds[1],atomicLoad(&farZ));}
}
