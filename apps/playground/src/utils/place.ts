export interface Box { x: number, y: number, w: number, h: number }

export function overlap(a: Box, b: Box): number {
  return Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
}

/** The top-left-most spot inside `area` where a w×h box overlaps `taken` the least (ties go to the topmost, then leftmost). */
export function place(w: number, h: number, taken: Box[], area: Box, step = 16): { x: number, y: number } {
  let best = { x: area.x, y: area.y, cost: Infinity }
  for (let x = area.x; x <= Math.max(area.x, area.x + area.w - w); x += step) {
    for (let y = area.y; y <= Math.max(area.y, area.y + area.h - h); y += step) {
      const cost = taken.reduce((s, t) => s + overlap({ x, y, w, h }, t), 0)
      if (cost < best.cost || (cost === best.cost && (y < best.y || (y === best.y && x < best.x))))
        best = { x, y, cost }
    }
  }
  return { x: best.x, y: best.y }
}

/** n equal cells tiling `area` in a grid shaped like it, `gap` apart: the layout when windows cannot all fit at their sizes. */
export function grid(n: number, area: Box, gap = 8): Box[] {
  const cols = Math.max(1, Math.round(Math.sqrt((n * area.w) / area.h)))
  const rows = Math.ceil(n / cols)
  const [w, h] = [(area.w - gap * (cols - 1)) / cols, (area.h - gap * (rows - 1)) / rows]
  return Array.from({ length: n }, (_, i) => ({
    x: area.x + (i % cols) * (w + gap),
    y: area.y + Math.floor(i / cols) * (h + gap),
    w,
    h,
  }))
}
