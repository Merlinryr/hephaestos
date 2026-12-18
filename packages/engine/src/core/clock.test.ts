import { expect, it } from 'vitest'
import { SIM_STEP } from '../gpu/conventions'
import { createClock } from './clock'
import { createDrs, FRAME_BUDGET_MS } from './drs'

it('steps at 1/120 s with an accumulator, at most 4 steps per frame', () => {
  let n = 0
  const c = createClock(() => n++)
  c.tick(0)
  c.tick(1000 / 60)
  expect(c.steps).toBe(2)
  c.tick(1000 / 60 + 1000 / 240)
  expect(c.steps).toBe(2)
  expect(c.alpha).toBeCloseTo(0.5)
  c.tick(2000)
  expect(c.steps).toBe(6)
  expect(n).toBe(6)
  expect(c.alpha).toBeLessThan(1)
})

it('pauses, steps exactly and resets', () => {
  const c = createClock()
  c.tick(0)
  c.pause()
  c.tick(500)
  expect(c.steps).toBe(0)
  c.step(10)
  expect([c.steps, c.status, c.alpha, c.time]).toEqual([10, 'paused', 0, 10 * SIM_STEP])
  c.reset()
  expect([c.steps, c.status]).toEqual([0, 'paused'])
  c.resume()
  c.tick(510)
  expect(c.steps).toBe(1)
})

it('drops render scale under load and recovers with hysteresis', () => {
  const d = createDrs(0.5)
  for (let i = 0; i < 200; i++)
    d.sample(12)
  expect(d.scale).toBe(0.5)
  for (let i = 0; i < 59; i++)
    d.sample(FRAME_BUDGET_MS * 0.5)
  expect(d.scale).toBe(0.5)
  d.sample(FRAME_BUDGET_MS * 0.5)
  expect(d.scale).toBe(0.55)
  for (let i = 0; i < 59; i++)
    d.sample(FRAME_BUDGET_MS * 0.9)
  expect(d.scale).toBe(0.55)
})

it('preserves the upper median decision after long periods at native resolution', () => {
  const d = createDrs(0.5, 10)
  for (let i = 0; i < 7200; i++)
    d.sample(10)
  for (let i = 0; i < 7199; i++)
    d.sample(11)
  expect(d.scale).toBe(1)
  expect(d.sample(11)).toBe(true)
  expect(d.scale).toBe(0.95)
  for (let i = 0; i < 14; i++)
    d.sample(11)
  expect(d.scale).toBe(0.95)
  expect(d.sample(11)).toBe(true)
})
