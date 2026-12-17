export type Rgb = [number, number, number]

/** h, s, v in 0–1 → linear-free RGB 0–1. */
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const f = (n: number): number => {
    const k = (n + h * 6) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return [
    f(5),
    f(3),
    f(1),
  ]
}

export function rgbToHsv([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  const h = d === 0
    ? 0
    : max === r
      ? ((g - b) / d + 6) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4
  return [
    h / 6,
    max
      ? d / max
      : 0,
    max,
  ]
}

/** Clamps channels over 1 (HDR tints) for display. */
export const toHex = (c: Rgb): string => `#${c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`

export function fromHex(hex: string): Rgb | undefined {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m)
    return undefined
  const v = Number.parseInt(m[1]!, 16)
  return [(v >> 16 & 255) / 255, (v >> 8 & 255) / 255, (v & 255) / 255]
}
