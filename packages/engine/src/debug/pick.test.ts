import { expect, it } from 'vitest'
import { cameraUniforms, defaultCamera } from '../core/camera'
import { mul, transform } from '../utils/mat4'
import { pickMatrix } from './pick'

it('maps the picked pixel to the centre of clip space', () => {
  const u = {
    viewProj: Array.from({ length: 16 }).fill(0),
  } as never as Parameters<typeof cameraUniforms>[2]
  cameraUniforms(defaultCamera(), 4 / 3, u)
  const [x, y, , w] = transform(u.viewProj, [1, 0.5, -2])
  const px = ((x / w) * 0.5 + 0.5) * 800 - 0.5
  const py = (0.5 - (y / w) * 0.5) * 600 - 0.5
  const [x2, y2, , w2] = transform(mul(pickMatrix(px, py, 800, 600), u.viewProj), [1, 0.5, -2])
  expect([x2 / w2, y2 / w2]).toEqual([
    expect.closeTo(0, 6),
    expect.closeTo(0, 6),
  ])
})
