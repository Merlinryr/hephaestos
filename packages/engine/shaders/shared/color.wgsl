// sRGB transfer (IEC 61966-2-1) and Rec. 709 luminance. All lighting math stays linear; encode once at output.

fn srgbEncode(c: vec3f) -> vec3f {
  let hi = 1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055;
  return select(hi, c * 12.92, c <= vec3f(0.0031308));
}

fn srgbDecode(c: vec3f) -> vec3f {
  let hi = pow(max((c + 0.055) / 1.055, vec3f(0.0)), vec3f(2.4));
  return select(hi, c / 12.92, c <= vec3f(0.04045));
}

fn luminance(c: vec3f) -> f32 {
  return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}
