import type { Vec3 } from './mat4'

/** Octahedral encoding of a unit vector into [-1, 1]^2, as `octEncode` in shaders/shared/math.wgsl. */
export function octEncode([x, y, z]: Vec3): [number, number] {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z)
  const [px, py] = [x / s, y / s]
  return z >= 0
    ? [px, py]
    : [(1 - Math.abs(py)) * (px >= 0
        ? 1
        : -1), (1 - Math.abs(px)) * (py >= 0
        ? 1
        : -1)]
}
