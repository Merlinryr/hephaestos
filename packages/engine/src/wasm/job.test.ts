import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { runJob } from './job'
import { BrickLayout, BricksInLayout, readBrick } from './layout.gen'
import { compileWasm, instantiateWasm } from './loader'

it('procgen_bricks is byte-identical across runs and wasm instances', async () => {
  const module = await compileWasm(new Response(readFileSync(new URL('./heph.wasm', import.meta.url)), {
    headers: { 'content-type': 'application/wasm' },
  }))
  const [a, b] = await Promise.all([
    instantiateWasm(module),
    instantiateWasm(module),
  ])
  const input = (seed: number): ArrayBuffer => new Uint32Array([seed, 1000]).buffer
  expect(BricksInLayout.size).toBe(8)
  const out = runJob(a!, 'procgen_bricks', input(7))
  expect(out.byteLength).toBe(1000 * BrickLayout.size)
  expect(new Uint8Array(runJob(a!, 'procgen_bricks', input(7)))).toEqual(new Uint8Array(out))
  expect(new Uint8Array(runJob(b!, 'procgen_bricks', input(7)))).toEqual(new Uint8Array(out))
  expect(new Uint8Array(runJob(b!, 'procgen_bricks', input(8)))).not.toEqual(new Uint8Array(out))
  expect(readBrick(new DataView(out)).size).toEqual([0.24, 0.11, 0.12].map(Math.fround))
  expect(() => runJob(a!, 'procgen_bricks', new ArrayBuffer(4))).toThrow(/rejected/)
  expect(() => runJob(a!, 'nope', input(1))).toThrow(/unknown job/)
})
