import { expect, it } from 'vitest'
import { bounds, createMeshArena, meshRow, packVertices, VERTEX_STRIDE } from './arena'

function tri(n: number) {
  return {
    positions: new Float32Array(n * 3),
    normals: new Float32Array(n * 3).fill(0).map((_, i) => i % 3 === 2
      ? 1
      : 0),
  }
}

it('lays meshes and LODs end to end, LODs sharing the base vertex', () => {
  const arena = createMeshArena()
  expect(arena.add({
    ...tri(3),
    lods: [
      Uint32Array.of(0, 1, 2),
    ],
  })).toBe(1)
  expect(arena.add({
    ...tri(4),
    lods: [
      Uint32Array.of(0, 1, 2, 0, 2, 3),
      Uint32Array.of(0, 1, 3),
    ],
    lodSizes: [0.1],
  })).toBe(2)
  expect(arena.meshes.slice(1)).toMatchObject([
    {
      baseVertex: 0,
      vertexCount: 3,
      lods: [
        { firstIndex: 0, indexCount: 3 },
      ],
    },
    {
      baseVertex: 3,
      vertexCount: 4,
      lods: [
        { firstIndex: 3, indexCount: 6 },
        { firstIndex: 9, indexCount: 3 },
      ],
    },
  ])
  // Unused slots repeat the last LOD and are never selected.
  expect(meshRow(arena.meshes[2]!)).toMatchObject({
    firstIndex: [3, 9, 9, 9],
    indexCount: [6, 3, 3, 3],
    lodSize: [0.1, 0, 0, 0],
  })
})

it('rejects what is not 1 to 4 triangle-list LODs with decreasing sizes', () => {
  const arena = createMeshArena()
  const lod = Uint32Array.of(0, 1, 2)
  expect(() => arena.add({
    ...tri(2),
    lods: [
      Uint32Array.of(0, 1),
    ],
  })).toThrow(/triangle list/)
  expect(() => arena.add({
    ...tri(3),
    lods: [lod, lod, lod, lod, lod],
    lodSizes: [0.4, 0.3, 0.2, 0.1],
  })).toThrow(/1 to 4/)
  expect(() => arena.add({
    ...tri(3),
    lods: [lod, lod],
  })).toThrow(/lodSizes/)
  expect(() => arena.add({
    ...tri(3),
    lods: [lod, lod, lod],
    lodSizes: [0.1, 0.2],
  })).toThrow(/decreasing/)
  expect(() => arena.add({
    ...tri(3),
    lods: [lod, lod],
    lodSizes: [0],
  })).toThrow(/positive/)
})

it('bounds a mesh with its AABB and a sphere around the AABB center', () => {
  const { min, max, sphere } = bounds(Float32Array.of(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5))
  expect([min, max]).toEqual([
    [-0.5, -0.5, -0.5],
    [0.5, 0.5, 0.5],
  ])
  expect(sphere.slice(0, 3)).toEqual([0, 0, 0])
  expect(sphere[3]).toBeCloseTo(Math.sqrt(3) / 2, 6)
})

it('packs position, octahedral normal and f16 uv into 20 bytes', () => {
  const v = packVertices({
    positions: Float32Array.of(1, 2, 3),
    normals: Float32Array.of(0, 0, -1),
    uvs: Float32Array.of(0.5, 2),
    lods: [],
  })
  expect(v.byteLength).toBe(VERTEX_STRIDE)
  expect([
    ...new Float32Array(v, 0, 3),
  ]).toEqual([1, 2, 3])
  expect([
    ...new Int16Array(v, 12, 2),
  ]).toEqual([32767, 32767])
  expect([
    ...new Float16Array(v, 16, 2),
  ]).toEqual([0.5, 2])
})
