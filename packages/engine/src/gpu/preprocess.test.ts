import { expect, it } from 'vitest'
import { mapMessages, preprocess } from './preprocess'

const sources = {
  'main.wgsl': [
    '#include "shared/a.wgsl"',
    '#include "shared/a.wgsl"',
    '#if HAS_X',
    '  #if HAS_Y',
    'xy();',
    '  #else',
    'x();',
    '  #endif',
    '#else',
    'none();',
    '#endif',
    '#define N 64',
    'let n = N;',
  ].join('\n'),
  'shared/a.wgsl': 'a();\r\nfn broken(',
}

it('includes once, nests #if/#else, expands valued defines', () => {
  expect(preprocess('main.wgsl', sources, { HAS_X: true }).code).toBe('a();\nfn broken(\nx();\nlet n = 64;')
  expect(preprocess('main.wgsl', sources, { HAS_X: true, HAS_Y: true }).code).toContain('xy();')
  expect(preprocess('main.wgsl', sources).code).toContain('none();')
})

it('maps output lines back to their source file and line', () => {
  const { map } = preprocess('main.wgsl', sources, { HAS_X: true })
  expect(mapMessages([
    { type: 'error', lineNum: 2, message: 'expected )' },
    { type: 'error', lineNum: 4, message: 'x' },
  ], map))
    .toEqual(['shared/a.wgsl:2: error: expected )', 'main.wgsl:13: error: x'])
})

it('reports missing includes and unbalanced blocks with their location', () => {
  expect(() => preprocess('m', { m: '#include "nope.wgsl"' })).toThrow('m:1: shader "nope.wgsl" not found')
  expect(() => preprocess('m', { m: '#if A' })).toThrow('unterminated #if')
  expect(() => preprocess('m', { m: 'a\n#endif' })).toThrow('m:2: #endif without #if')
})
