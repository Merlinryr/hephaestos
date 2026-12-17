import { expect, it } from 'vitest'
import { DEPTH_FORMAT, GBUFFER, TEXEL_BYTES } from './conventions'

it('keeps the G-buffer within 20 bytes per pixel, depth included (M07 V1)', () => {
  const formats: GPUTextureFormat[] = [
    ...Object.values(GBUFFER),
    DEPTH_FORMAT,
  ]
  const bytes = formats.reduce((n, f) => n + (TEXEL_BYTES[f] ?? Infinity), 0)
  expect(bytes).toBeLessThanOrEqual(20)
})
