import { expect, it } from 'vitest'
import { fitPixels } from './canvas'
import { samplerKey } from './resources'

it('keys samplers by descriptor content, not key order or label', () => {
  expect(samplerKey({ magFilter: 'linear', minFilter: 'nearest', label: 'a' }))
    .toBe(samplerKey({ minFilter: 'nearest', magFilter: 'linear' }))
  expect(samplerKey({ magFilter: 'linear' })).not.toBe(samplerKey({ magFilter: 'nearest' }))
})

it('caps the canvas at the tier pixel budget, keeping aspect', () => {
  expect(fitPixels([1920, 1080], 3840 * 2160)).toEqual([1920, 1080])
  expect(fitPixels([3840, 2160], 1280 * 720)).toEqual([1280, 720])
  expect(fitPixels([0, 0], 100)).toEqual([1, 1])
})
