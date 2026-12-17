@group(1) @binding(0) var src:texture_2d<f32>;
@group(1) @binding(1) var dest:texture_storage_2d<rgba16float,write>;
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u){
 if all(id.xy<textureDimensions(src)){
  textureStore(dest,id.xy,textureLoad(src,id.xy,0));
 }
}
