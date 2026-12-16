import type { Mat4, Vec3 } from '../utils/mat4'
import type { FrameUniforms } from '../wasm/layout.gen'
import { mul, perspective, perspectiveInverse, rigidInverse, viewMatrix } from '../utils/mat4'

export type CameraMode = 'orbit' | 'fly' | 'top' | 'locked'

/**
 * One active camera, plain JSON. Orientation is always yaw (around +Y, 0 looks down -Z) and pitch (up positive).
 * orbit and top keep target, distance; fly and locked keep position. resolveCamera derives the other.
 */
export interface Camera {
  mode: CameraMode
  position: Vec3
  target: Vec3
  yaw: number
  pitch: number
  distance: number
  fovY: number
  near: number
}

export function defaultCamera(): Camera {
  return resolveCamera({
    mode: 'orbit',
    position: [0, 0, 0],
    target: [0, 0, 0],
    yaw: 0.6,
    pitch: -0.45,
    distance: 12,
    fovY: Math.PI / 3.5,
    near: 0.05,
  })
}

export function cameraBasis({ yaw, pitch }: Camera): { s: Vec3, u: Vec3, f: Vec3 } {
  const [cy, sy, cp, sp] = [
    Math.cos(yaw),
    Math.sin(yaw),
    Math.cos(pitch),
    Math.sin(pitch),
  ]
  // Right stays horizontal, so straight down (top) is not degenerate.
  return {
    s: [cy, 0, -sy],
    u: [sy * sp, cp, cy * sp],
    f: [-sy * cp, sp, -cy * cp],
  }
}

/** Makes the redundant fields agree with the mode's source of truth. Returns the same object. */
export function resolveCamera(c: Camera): Camera {
  if (c.mode === 'top')
    c.pitch = -Math.PI / 2
  const { f } = cameraBasis(c)
  const along = (p: Vec3, k: number): Vec3 => [p[0] + f[0] * k, p[1] + f[1] * k, p[2] + f[2] * k]
  if (c.mode === 'orbit' || c.mode === 'top')
    c.position = along(c.target, -c.distance)
  else c.target = along(c.position, c.distance)
  return c
}

/** Fills the camera half of the frame uniforms; the old viewProj becomes prevViewProj. */
export function cameraUniforms(c: Camera, aspect: number, u: FrameUniforms): void {
  const { s, u: up, f } = cameraBasis(c)
  const view = viewMatrix(c.position, s, up, f)
  const proj = perspective(c.fovY, aspect, c.near)
  const viewProj = mul(proj, view)
  Object.assign(u, {
    prevViewProj: u.viewProj,
    view,
    proj,
    viewProj,
    invViewProj: mul(rigidInverse(view), perspectiveInverse(c.fovY, aspect, c.near)),
    camPos: [...c.position],
  } satisfies Partial<Record<keyof FrameUniforms, Mat4 | Vec3>>)
}
