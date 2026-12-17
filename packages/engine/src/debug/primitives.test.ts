import { expect, it } from 'vitest'
import { createMeshArena } from '../render/geometry/arena'
import { box } from '../render/geometry/shapes'
import { loadEntities, saveEntities, Scene } from '../scene'
import { addPrimitives, primitives } from './primitives'

it('winds every primitive triangle counter-clockwise from outside', () => {
  for (const { positions, normals, lods: [indices] } of [
    ...Object.values(primitives()),
    box([0.25, 0.125, 0.12]),
  ]) {
    expectOutward(positions, normals, indices!)
  }
})

function expectOutward(positions: Float32Array, normals: Float32Array, indices: Uint32Array): void {
  const p = (i: number) => [0, 1, 2].map(k => positions[i * 3 + k]!)
  const n = (i: number) => [0, 1, 2].map(k => normals[i * 3 + k]!)
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!].map(p) as number[][]
    const e1 = [0, 1, 2].map(k => b![k]! - a![k]!)
    const e2 = [0, 1, 2].map(k => c![k]! - a![k]!)
    const cross = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!]
    const area = Math.hypot(...cross)
    if (area > 1e-9)
      expect(cross.reduce((s, v, k) => s + v * n(indices[t]!)[k]!, 0)).toBeGreaterThan(0)
  }
}

it('round-trips scene entities through JSON, parents first', () => {
  const arena = createMeshArena()
  addPrimitives(arena)
  addPrimitives(arena)
  expect(arena.names).toEqual({ box: 1, sphere: 2, plane: 3 })
  const MESH = arena.names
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
