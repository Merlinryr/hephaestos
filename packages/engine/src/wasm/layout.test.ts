import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { readTransform, TransformLayout } from './layout.gen'
import { compileWasm, instantiateWasm } from './loader'

it('reads a Transform written by Rust through the generated accessors', async () => {
  await compileWasm(new Response(readFileSync(new URL('./heph.wasm', import.meta.url)), {
    headers: { 'content-type': 'application/wasm' },
  }))
  const wasm = await instantiateWasm()
  const ptr = wasm.heph_alloc(TransformLayout.size, TransformLayout.align)
  expect(ptr % TransformLayout.align).toBe(0)
  wasm.heph_debug_transform(ptr)
  expect(readTransform(new DataView(wasm.memory.buffer), ptr)).toEqual({
    pos: [1.5, -2.25, 3],
    scale: 0.5,
    rot: [
      0,
      0,
      Math.fround(Math.SQRT1_2),
      Math.fround(Math.SQRT1_2),
    ],
  })
  wasm.heph_free(ptr, TransformLayout.size, TransformLayout.align)
})
