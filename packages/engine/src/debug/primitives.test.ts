import { expect, it } from 'vitest'
import { loadEntities, saveEntities, Scene } from '../scene'
import { MESH, primitives } from './primitives'

it('winds every primitive triangle counter-clockwise from outside', () => {
  const { vertices, indices } = primitives()
  const f = new Float32Array(vertices)
  const p = (i: number) => [0, 1, 2].map(k => f[i * 7 + k]!)
  const n = (i: number) => [3, 4, 5].map(k => f[i * 7 + k]!)
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!].map(p) as number[][]
    const e1 = [0, 1, 2].map(k => b![k]! - a![k]!)
    const e2 = [0, 1, 2].map(k => c![k]! - a![k]!)
    const cross = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!]
    const area = Math.hypot(...cross)
    if (area > 1e-9)
      expect(cross.reduce((s, v, k) => s + v * n(indices[t]!)[k]!, 0)).toBeGreaterThan(0)
  }
})

it('round-trips scene entities through JSON, parents first', () => {
  const s = new Scene()
  const json = [
    {
      mesh: 'box',
      material: '#ff8000',
      transform: {
        pos: [1, 2, 3] as [number, number, number],
      },
    },
    { mesh: 'sphere', parent: 0, flags: 4 },
  ]
  loadEntities(s, json, MESH)
  const saved = saveEntities(s, MESH)
  expect(saved.map(e => [e.mesh, e.parent, e.flags])).toEqual([
    ['box', undefined, undefined],
    ['sphere', 0, 4],
  ])
  expect(saved[0]!.material).toBe(0xFF0080FF)
  const t = new Scene()
  loadEntities(t, saved, MESH)
  expect(saveEntities(t, MESH)).toEqual(saved)
  expect(() => loadEntities(t, [
    { mesh: 'cone' },
  ], MESH)).toThrow(/unknown mesh/)
})
