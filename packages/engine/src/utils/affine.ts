// 3×4 affine matrices stored as three rows of 4 floats (M01: `InstanceGpu.model`).

/** Writes translation `p`, uniform scale `s` and unit quaternion `q` as affine rows into `m[o..o+12]`. */
export function trsToAffine(m: Float32Array, o: number, px: number, py: number, pz: number, s: number, qx: number, qy: number, qz: number, qw: number): void {
  const x2 = qx + qx
  const y2 = qy + qy
  const z2 = qz + qz
  const xx = qx * x2
  const xy = qx * y2
  const xz = qx * z2
  const yy = qy * y2
  const yz = qy * z2
  const zz = qz * z2
  const wx = qw * x2
  const wy = qw * y2
  const wz = qw * z2
  m[o] = (1 - yy - zz) * s
  m[o + 1] = (xy - wz) * s
  m[o + 2] = (xz + wy) * s
  m[o + 3] = px
  m[o + 4] = (xy + wz) * s
  m[o + 5] = (1 - xx - zz) * s
  m[o + 6] = (yz - wx) * s
  m[o + 7] = py
  m[o + 8] = (xz - wy) * s
  m[o + 9] = (yz + wx) * s
  m[o + 10] = (1 - xx - yy) * s
  m[o + 11] = pz
}

/** `out = a · b`. `out` may alias `b` but not `a`. */
export function mulAffine(out: Float32Array, oo: number, a: Float32Array, ao: number, b: Float32Array, bo: number): void {
  const b0 = b[bo]!
  const b1 = b[bo + 1]!
  const b2 = b[bo + 2]!
  const b3 = b[bo + 3]!
  const b4 = b[bo + 4]!
  const b5 = b[bo + 5]!
  const b6 = b[bo + 6]!
  const b7 = b[bo + 7]!
  const b8 = b[bo + 8]!
  const b9 = b[bo + 9]!
  const b10 = b[bo + 10]!
  const b11 = b[bo + 11]!
  for (let r = 0; r < 12; r += 4) {
    const a0 = a[ao + r]!
    const a1 = a[ao + r + 1]!
    const a2 = a[ao + r + 2]!
    out[oo + r] = a0 * b0 + a1 * b4 + a2 * b8
    out[oo + r + 1] = a0 * b1 + a1 * b5 + a2 * b9
    out[oo + r + 2] = a0 * b2 + a1 * b6 + a2 * b10
    out[oo + r + 3] = a0 * b3 + a1 * b7 + a2 * b11 + a[ao + r + 3]!
  }
}
