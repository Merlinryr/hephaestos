import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { parseGlb } from './glb'

function roof() {
  return Uint8Array.from(readFileSync('tests/assets/roof.glb')).buffer
}

it('decodes interleaved quantized positions, signed normals, tiled UVs and indices', () => {
  const [part] = parseGlb(roof(), n => n === 'terracotta'
    ? 5
    : 0)
  expect(part).toMatchObject({
    name: 'roof',
    mesh: 0,
    primitive: 0,
    material: 5,
  })
  const g = part!.geometry
  expect(Array.from(g.positions.slice(0, 6))).toEqual([1, 0, 1, 1, 0, -1])
  expect(g.normals[6 * 3]).toBeCloseTo(-90 / 127)
  expect(g.uvs![0]).toBe(2)
  expect(g.lods[0]).toEqual(Uint32Array.from({ length: 12 }, (_, i) => i))
})

it('rejects truncation, out-of-bounds views and invalid vertex indices', () => {
  const bytes = roof()
  const view = new DataView(bytes)
  const parse = () => parseGlb(bytes, () => 0)
  expect(() => parseGlb(bytes.slice(0, -1), () => 0)).toThrow(/header/)
  view.setUint16(bytes.byteLength - 2, 12, true)
  expect(parse).toThrow(/triangles/)
  const json = new Uint8Array(bytes, 20, view.getUint32(12, true))
  json.set(new TextEncoder().encode(new TextDecoder().decode(json).replace('"byteOffset":192', '"byteOffset":196')))
  expect(parse).toThrow(/accessor range/)
})
