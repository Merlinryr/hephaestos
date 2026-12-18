#include "shading/common.wgsl"
// Guides pack visibility, reverse depth and the octahedral normal.
fn similarity(a:vec4f,b:vec4f)->f32 {
 let depthWeight=1-smoothstep(.01,.07,abs(a.y-b.y)/max(a.y,EPS));
 let aoWeight=1-smoothstep(.05,.4,abs(a.x-b.x));
 return depthWeight*aoWeight*smoothstep(.75,.99,dot(octDecode(a.zw),octDecode(b.zw)));
}
