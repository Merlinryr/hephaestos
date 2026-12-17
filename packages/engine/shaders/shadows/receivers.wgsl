#include "shading/common.wgsl"
#include "shadows/cascade.wgsl"
@group(1) @binding(0) var depth:texture_depth_2d;
@group(1) @binding(1) var<storage,read> views:array<mat4x4f>;
@group(1) @binding(2) var<storage,read_write> rows:array<atomic<u32>,128>;

// Adjacent pixels usually hit one cell. Merge them before touching global memory.
var<workgroup> tile:array<atomic<u32>,128>;
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) lane:u32){
  if all(id.xy<textureDimensions(depth)){
    let d=textureLoad(depth,id.xy,0);
    if d>0 {
      let p=position(vec2i(id.xy),d);
      // Only the cascades the resolve can pick: the first one covering p, plus the next near its edge.
      for(var i=0u;i<u32(CASCADE_COUNT);i++){
        let c=sunCoord(views[i],p,0);
        if c.w==0 {continue;}
        let cell=vec2u(clamp(c.xy*16+16,vec2f(0),vec2f(31)));
        atomicOr(&tile[i*32u+cell.y],1u<<cell.x);
        if sunCoord(views[i],p,16).w>0 {break;}
      }
    }
  }
  workgroupBarrier();
  for(var i=lane;i<32u*u32(CASCADE_COUNT);i+=64u){
    let bits=atomicLoad(&tile[i]);
    if bits!=0u {atomicOr(&rows[i],bits);}
  }
}
