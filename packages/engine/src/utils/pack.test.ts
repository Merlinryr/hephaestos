import type { Vec3 } from './mat4'
import { expect, it } from 'vitest'
import { octEncode } from './pack'

// Inverse of octEncode, as octDecode in shaders/shared/math.wgsl.
function decode([x, y]: [number, number]): Vec3 {
  const z = 1 - Math.abs(x) - Math.abs(y)
  const t = Math.max(-z, 0)
  const n: Vec3 = [x + (x >= 0
    ? -t
    : t), y + (y >= 0
    ? -t
    : t), z]
  const l = Math.hypot(...n)
  return n.map(c => c / l) as Vec3
}

it('round-trips the axes and a lower-hemisphere diagonal through the octahedron', () => {
  const s = Math.SQRT1_2
  for (const n of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
    [s, s * 0.6, -s * 0.8],
  ] as Vec3[]) {
    const e = octEncode(n)
    expect(Math.max(Math.abs(e[0]), Math.abs(e[1]))).toBeLessThanOrEqual(1)
    decode(e).forEach((c, k) => expect(c).toBeCloseTo(n[k]! / Math.hypot(...n), 6))
  }
})
