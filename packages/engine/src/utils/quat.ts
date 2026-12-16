import type { Vec3 } from './mat4'

/** Unit quaternion, xyzw (Transform.rot). */
export type Quat = [number, number, number, number]

export function qmul([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

export const qconj = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w]

export function qaxis([x, y, z]: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2) / (Math.hypot(x, y, z) || 1)
  return [
    x * s,
    y * s,
    z * s,
    Math.cos(angle / 2),
  ]
}

export function qnormalize(q: Quat): Quat {
  const n = Math.hypot(...q) || 1
  return q.map(v => v / n) as Quat
}
