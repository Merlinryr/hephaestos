import type { FrameUniforms } from '../wasm/layout.gen'
import { expect, it } from 'vitest'
import { transform } from '../utils/mat4'
import { cameraUniforms, defaultCamera, resolveCamera } from './camera'

function u() {
  return ({
    viewProj: Array.from({ length: 16 }).fill(0),
  }) as unknown as FrameUniforms
}

it('projects with reverse-Z and an infinite far plane', () => {
  const c = resolveCamera({
    ...defaultCamera(),
    mode: 'fly',
    position: [0, 0, 0],
    yaw: 0,
    pitch: 0,
  })
  const uf = u()
  cameraUniforms(c, 1, uf)
  const depth = (z: number): number => {
    const [, , cz, w] = transform(uf.viewProj, [0, 0, z])
    return cz / w
  }
  expect(depth(-c.near)).toBeCloseTo(1)
  expect(depth(-1e9)).toBeCloseTo(0)
  expect(depth(-10)).toBeGreaterThan(depth(-20))
})

it('inverts view-projection and keeps the last one as prevViewProj', () => {
  const c = defaultCamera()
  const uf = u()
  cameraUniforms(c, 16 / 9, uf)
  const first = uf.viewProj
  cameraUniforms(c, 16 / 9, uf)
  expect(uf.prevViewProj).toBe(first)
  const clip = transform(uf.viewProj, [1, 2, 3])
  const back = transform(uf.invViewProj, [clip[0], clip[1], clip[2]], clip[3])
  expect(back.slice(0, 3).map(v => v / back[3])).toEqual([1, 2, 3].map(v => expect.closeTo(v, 4)))
})

it('switches orbit ↔ fly with no position change, and top looks straight down', () => {
  const c = defaultCamera()
  const p = [...c.position]
  resolveCamera(Object.assign(c, { mode: 'fly' }))
  resolveCamera(Object.assign(c, { mode: 'orbit' }))
  expect(c.position).toEqual(p.map(v => expect.closeTo(v, 9)))
  const top = resolveCamera({ ...c, mode: 'top' })
  expect(top.position[1] - top.target[1]).toBeCloseTo(top.distance)
})
