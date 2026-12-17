import { describe, expect, it } from 'vitest'
import { fromHex, hsvToRgb, rgbToHsv, toHex } from './color'
import { eulerToQuat, quatToEuler } from './euler'

describe('hud utils', () => {
  it('round-trips colours', () => {
    for (const c of [
      [1, 0, 0],
      [0.2, 0.6, 0.4],
      [0, 0, 0],
    ] as const) {
      const [h, s, v] = rgbToHsv([...c])
      hsvToRgb(h, s, v).forEach((x, i) => expect(x).toBeCloseTo(c[i]!, 5))
    }
    expect(toHex(fromHex('#3a7fc0')!)).toBe('#3a7fc0')
  })
  it('round-trips euler angles', () => {
    const e: [number, number, number] = [30, -45, 120]
    quatToEuler(eulerToQuat(e)).forEach((x, i) => expect(x).toBeCloseTo(e[i]!, 4))
  })
})

describe('place', async () => {
  const { place } = await import('./place')
  const area = { x: 0, y: 0, w: 400, h: 300 }
  it('takes the top-left corner when free', () => {
    expect(place(100, 100, [], area)).toEqual({ x: 0, y: 0 })
  })
  it('avoids taken boxes', () => {
    expect(place(100, 100, [
      { x: 0, y: 0, w: 200, h: 300 },
    ], area)).toEqual({ x: 208, y: 0 })
  })
  it('minimises overlap when nothing is free', () => {
    const p = place(300, 300, [
      { x: 0, y: 0, w: 100, h: 300 },
    ], area)
    expect(p.x).toBe(96)
  })
})

describe('grid', async () => {
  const { grid, overlap } = await import('./place')
  it('tiles 11 cells inside the area without overlap', () => {
    const area = { x: 0, y: 0, w: 1600, h: 1000 }
    const cells = grid(11, area)
    expect(cells).toHaveLength(11)
    for (const c of cells) expect(c.x + c.w <= 1600 + 1e-9 && c.y + c.h <= 1000 + 1e-9).toBe(true)
    cells.forEach((a, i) => cells.slice(i + 1).forEach(b => expect(overlap(a, b)).toBe(0)))
  })
})
