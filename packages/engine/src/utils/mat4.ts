// Column-major 4×4 (WGSL `mat4x4f`, `m * v`). Distinct from the row-stored instance affines in affine.ts.
export type Vec3 = [number, number, number]
export type Mat4 = number[]

export function mul(a: Mat4, b: Mat4): Mat4 {
  const out = Array.from<number>({ length: 16 })
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++)
      out[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!
  }
  return out
}

/** Reverse-Z, infinite far (architecture §3): view depth -near → 1, -∞ → 0. Right-handed, looking down -Z. */
export function perspective(fovY: number, aspect: number, near: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2)
  return [
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    0,
    -1,
    0,
    0,
    near,
    0,
  ]
}

export function perspectiveInverse(fovY: number, aspect: number, near: number): Mat4 {
  const f = 1 / Math.tan(fovY / 2)
  return [
    aspect / f,
    0,
    0,
    0,
    0,
    1 / f,
    0,
    0,
    0,
    0,
    0,
    1 / near,
    0,
    0,
    -1,
    0,
  ]
}

/** World → view for a camera at eye with orthonormal right s, up u, forward f. */
export function viewMatrix(eye: Vec3, s: Vec3, u: Vec3, f: Vec3): Mat4 {
  const dot = (a: Vec3): number => a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]
  return [
    s[0],
    u[0],
    -f[0],
    0,
    s[1],
    u[1],
    -f[1],
    0,
    s[2],
    u[2],
    -f[2],
    0,
    -dot(s),
    -dot(u),
    dot(f),
    1,
  ]
}

/** Inverse of a rotation + translation matrix. */
export function rigidInverse(m: Mat4): Mat4 {
  const t = [m[12]!, m[13]!, m[14]!]
  const out = [
    m[0]!,
    m[4]!,
    m[8]!,
    0,
    m[1]!,
    m[5]!,
    m[9]!,
    0,
    m[2]!,
    m[6]!,
    m[10]!,
    0,
    0,
    0,
    0,
    1,
  ]
  for (let r = 0; r < 3; r++) out[12 + r] = -(out[r]! * t[0]! + out[4 + r]! * t[1]! + out[8 + r]! * t[2]!)
  return out
}

export function transform(m: Mat4, [x, y, z]: Vec3, w = 1): [number, number, number, number] {
  return [0, 1, 2, 3].map(r => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]! * w) as [number, number, number, number]
}
