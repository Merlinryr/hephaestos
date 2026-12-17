import { describe, expect, it } from 'vitest'
import { gate, group, percentile, summary } from './gate.mjs'

describe('percentile', () => {
  it('uses nearest rank on known samples', () => {
    const v = Array.from({ length: 100 }, (_, i) => 100 - i)
    expect(summary(v)).toEqual({ n: 100, median: 50, p95: 95 })
    expect(percentile([3, 1, 2], 50)).toBe(2)
    expect(percentile([1, 2, 3, 4], 50)).toBe(2)
    expect(percentile(Array.from({ length: 20 }, (_, i) => i + 1), 95)).toBe(19)
    expect(percentile([7], 95)).toBe(7)
    expect(percentile([], 95)).toBeNull()
  })
  it('sums a pass group per frame before the percentile', () => {
    const run = {
      gpuMs: {
        'g.a': [1, 0, 0, 0],
        'g.b': [0, 1, 0, 0],
      },
    }
    expect(group(run, ['g.a', 'g.b'], 'g.')).toEqual([1, 1, 0, 0])
    expect(percentile(group(run, ['g.a', 'g.b'], 'g.'), 50)).toBe(0)
  })
})

const frames = 4
const ms = v => Array.from({ length: frames }).fill(v)
function run(gpu = 1) {
  return {
    cpuMs: ms(1),
    gpuMs: {
      'frame': ms(gpu + 0.5),
      'geometry.late': ms(gpu),
      'post': ms(0.5),
    },
    untimed: 0,
  }
}
function report(o = {}) {
  return {
    profile: 'ref',
    device: { vendor: 'nvidia', architecture: 'ampere' },
    output: [1920, 1080],
    timing: { source: 'timestamp' },
    renderScale: 1,
    tier: 'high',
    frames,
    passes: ['geometry.late', 'post'],
    runs: [
      run(),
      run(),
    ],
    ...o,
  }
}
const ref = {
  status: 'confirmed',
  cpuMs: 4,
  gpuMs: 7,
  output: [1920, 1080],
  tiers: ['high'],
  adapters: [
    { vendor: 'nvidia', architecture: 'ampere' },
  ],
  passes: { 'geometry.': 1.4 },
}
function profiles(o = {}) {
  return {
    ref: {
      ...ref,
      ...o,
    },
  }
}
const failed = r => r.checks.filter(c => c.status === 'fail').map(c => c.check)

describe('gate', () => {
  it('passes a complete, in-budget report on a confirmed profile', () => {
    expect(gate(report(), profiles())).toEqual({ status: 'pass', checks: [] })
  })
  it('fails an over-budget pass on the worst run', () => {
    const r = gate(report({
      runs: [
        run(),
        run(2),
      ],
    }), profiles())
    expect(r.status).toBe('fail')
    expect(failed(r)).toEqual(['pass geometry.'])
  })
  it('fails an over-budget frame', () => {
    expect(failed(gate(report(), profiles({ gpuMs: 1 })))).toEqual(['gpu'])
  })
  it('fails a missing query instead of reading it as zero', () => {
    const r = run()
    delete r.gpuMs.post
    const g = gate(report({
      runs: [
        run(),
        r,
      ],
    }), profiles())
    expect(g.status).toBe('fail')
    expect(g.checks[0].detail).toMatch(/missing GPU query samples for post/)
  })
  it('fails without timestamp queries', () => {
    expect(failed(gate(report({
      timing: { source: 'queue-elapsed' },
    }), profiles()))).toEqual(['metric'])
  })
  it('leaves a null factor ungated and rejects any scalar factor', () => {
    expect(gate(report(), profiles({ factor: null })).status).toBe('ungated')
    expect(failed(gate(report(), profiles({ factor: 1.5 })))).toEqual(['factor'])
  })
  it('fails a run from another adapter or output', () => {
    expect(failed(gate(report({
      device: { vendor: 'nvidia', architecture: 'lovelace' },
    }), profiles()))).toEqual(['device'])
    expect(failed(gate(report({
      output: [1280, 720],
    }), profiles()))).toEqual(['output'])
    expect(failed(gate(report({ profile: 'nope' }), profiles()))).toEqual(['profile'])
  })
  it('fails quality below the floor and keeps an unagreed floor ungated', () => {
    expect(failed(gate(report({ tier: 'mid' }), profiles()))).toEqual(['quality'])
    expect(failed(gate(report({ renderScale: 0.75 }), profiles()))).toEqual(['quality'])
    expect(gate(report(), profiles({ tiers: null })).status).toBe('ungated')
  })
  it('keeps unconfirmed profiles ungated', () => {
    expect(gate(report(), profiles({ status: 'unconfirmed' })).status).toBe('ungated')
  })
})
