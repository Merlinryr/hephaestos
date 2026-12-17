type Quat = [number, number, number, number]
const DEG = 180 / Math.PI

/** XYZ intrinsic Euler angles in degrees from a unit quaternion [x, y, z, w]. */
export function quatToEuler([x, y, z, w]: Quat): [number, number, number] {
  const sy = Math.max(-1, Math.min(1, 2 * (w * y - z * x)))
  return [
    Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * DEG,
    Math.asin(sy) * DEG,
    Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * DEG,
  ]
}

export function eulerToQuat([ax, ay, az]: [number, number, number]): Quat {
  const [cx, sx, cy, sy, cz, sz] = [ax, ay, az].flatMap(a => [
    Math.cos(a / DEG / 2),
    Math.sin(a / DEG / 2),
  ]) as number[]
  return [
    sx! * cy! * cz! - cx! * sy! * sz!,
    cx! * sy! * cz! + sx! * cy! * sz!,
    cx! * cy! * sz! - sx! * sy! * cz!,
    cx! * cy! * cz! + sx! * sy! * sz!,
  ]
}
