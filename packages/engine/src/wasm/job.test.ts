import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createMeshArena } from '../render/geometry/arena'
import { brickMeshes, spawnBricks, wallInput } from '../render/geometry/bricks'
import { Scene } from '../scene'
import { runJob } from './job'
import { BrickLayout } from './layout.gen'
import { compileWasm, instantiateWasm } from './loader'

const L_WALL = {
  points: [
    [0, 0],
    [2, 0],
    [2, 2],
  ] as [number, number][],
  height: 1,
  seed: 7,
}

async function instances() {
  const module = await compileWasm(new Response(readFileSync(new URL('./heph.wasm', import.meta.url)), {
    headers: { 'content-type': 'application/wasm' },
  }))
  return Promise.all([
    instantiateWasm(module),
    instantiateWasm(module),
  ])
}

it('procgen_bricks is byte-identical across runs and wasm instances, and rejects bad input', async () => {
  const [a, b] = await instances()
  const out = runJob(a!, 'procgen_bricks', wallInput(L_WALL))
  // Two 2 m segments, 8 rows: 4 × 8 full + 4 × (7 full + 2 half) each.
  expect(out.byteLength).toBe(2 * 68 * BrickLayout.size)
  expect(new Uint8Array(runJob(a!, 'procgen_bricks', wallInput(L_WALL)))).toEqual(new Uint8Array(out))
  expect(new Uint8Array(runJob(b!, 'procgen_bricks', wallInput(L_WALL)))).toEqual(new Uint8Array(out))
  expect(new Uint8Array(runJob(b!, 'procgen_bricks', wallInput({ ...L_WALL, seed: 8 })))).not.toEqual(new Uint8Array(out))
  expect(() => runJob(a!, 'procgen_bricks', wallInput(L_WALL).slice(0, -1))).toThrow(/rejected/)
  expect(() => runJob(a!, 'procgen_bricks', wallInput({
    ...L_WALL,
    points: [
      [0, 0],
      [1e6, 0],
    ],
  }))).toThrow(/rejected/)
  expect(() => runJob(a!, 'nope', wallInput(L_WALL))).toThrow(/unknown job/)
})

it('spawns bricks lengthwise along their segment', async () => {
  const [a] = await instances()
  const scene = new Scene()
  const arena = createMeshArena()
  const meshes = brickMeshes(arena)
  expect(brickMeshes(arena)).toEqual(meshes)
  const handles = spawnBricks(scene, runJob(a!, 'procgen_bricks', wallInput(L_WALL)), meshes, [0xFF0000FF])
  scene.update()
  for (const h of handles) {
    const { world: w, transform: { pos }, mesh } = scene.get(h)!
    const along = pos[2] < 0.1 && pos[0] < 1.95
      ? [1, 0, 0]
      : [0, 0, 1]
    const x = [w[0]!, w[4]!, w[8]!]
    expect(x[0]! * along[0]! + x[2]! * along[2]!).toBeGreaterThan(0.95 * Math.hypot(...x))
    expect(meshes).toContain(mesh)
  }
})
