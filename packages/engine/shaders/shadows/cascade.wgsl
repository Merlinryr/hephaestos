// M08 R7: cascade lookup for screen (resolve) and world-space consumers (M09 GI, M13 fog), with `sun.views` and `sun.maps` bound.
// Light-space p in cascade m: xy in [-1, 1], z in [0, 1] (reverse-Z: larger is nearer the sun). w = 0 marks missing coverage.
fn sunCoord(m:mat4x4f,p:vec3f,marginTexels:f32)->vec4f{
 let c=(m*vec4f(p,1)).xyz;
 return vec4f(c,select(1.0,0.0,any(abs(c.xy)>vec2f(1-marginTexels/f32(MAP_SIZE))) || c.z<0 || c.z>1));
}
