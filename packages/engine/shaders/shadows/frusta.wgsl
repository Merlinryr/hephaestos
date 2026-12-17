// M08 R8: each cascade's light-space box as 12 GPU debug lines, coloured like the `cascades` view.
#include "debug/draw.wgsl"
@group(1) @binding(0) var<storage,read> views:array<mat4x4f>;

// The fit's matrices are affine with orthogonal rows, so the inverse is each row over its squared length.
fn corner(m:mat4x4f,k:u32)->vec3f{
 let c=vec3f(select(-1.0,1.0,(k&1u)!=0u),select(-1.0,1.0,(k&2u)!=0u),select(0.0,1.0,(k&4u)!=0u))-m[3].xyz;
 var p=vec3f(0);
 for(var r=0;r<3;r++){
  let row=vec3f(m[0][r],m[1][r],m[2][r]);
  p+=row/dot(row,row)*c[r];
 }
 return p;
}
@compute @workgroup_size(1)
fn main(){
 for(var v=0u;v<arrayLength(&views);v++){
  let color=fract(f32(v+1u)*vec3f(.235,.521,.792));
  for(var k=0u;k<8u;k++){
   for(var bit=1u;bit<8u;bit<<=1u){
    if (k&bit)==0u {debugLine(corner(views[v],k),corner(views[v],k|bit),color);}
   }
  }
 }
}
