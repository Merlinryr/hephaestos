import { canvas2d, INK } from '../../utils/dom'

export interface Series { label: string, color: string, values: number[] }

/** A scrolling line chart of shared history arrays: grid, a dashed budget line, live values in each series' colour. */
export function graph(series: Series[], opts: { height?: number, budget?: number, min?: number, unit?: string | undefined, fill?: boolean } = {}): { el: HTMLElement, draw: () => void } {
  const c = canvas2d('graph', opts.height ?? 70)
  const draw = (): void => {
    const { g, w, h } = c.fit()
    const peak = Math.max(opts.min ?? 0, (opts.budget ?? 0) * 1.25, ...series.flatMap(s => s.values)) * 1.1 || 1
    const y = (v: number): number => h - 2 - (v / peak) * (h - 14)
    g.strokeStyle = INK.faint
    g.lineWidth = 1
    for (let i = 1; i < 4; i++) {
      g.beginPath()
      g.moveTo(0, Math.round((h * i) / 4) + 0.5)
      g.lineTo(w, Math.round((h * i) / 4) + 0.5)
      g.stroke()
    }
    for (let x = w; x > 0; x -= 40) {
      g.beginPath()
      g.moveTo(Math.round(x) + 0.5, 0)
      g.lineTo(Math.round(x) + 0.5, h)
      g.stroke()
    }
    if (opts.budget) {
      g.strokeStyle = INK.red
      g.setLineDash([4, 4])
      g.beginPath()
      g.moveTo(0, Math.round(y(opts.budget)) + 0.5)
      g.lineTo(w, Math.round(y(opts.budget)) + 0.5)
      g.stroke()
      g.setLineDash([])
    }
    g.font = '10px ui-monospace, monospace'
    let label = 4
    for (const s of series) {
      const n = s.values.length
      const dx = w / Math.max(1, 239)
      g.strokeStyle = s.color
      g.beginPath()
      s.values.forEach((v, i) => g.lineTo(w - (n - 1 - i) * dx, y(v)))
      g.stroke()
      if (opts.fill && n) {
        g.lineTo(w, h)
        g.lineTo(w - (n - 1) * dx, h)
        g.fillStyle = `${s.color}22`
        g.fill()
      }
      const text = `${s.label} ${(s.values.at(-1) ?? 0).toFixed(2)}${opts.unit ?? ''}`
      g.fillStyle = s.color
      g.fillText(text, label, 10)
      label += g.measureText(text).width + 10
    }
    g.fillStyle = INK.dim
    g.textAlign = 'right'
    g.fillText(`${peak.toFixed(1)}${opts.unit ?? ''}`, w - 3, 10)
    g.textAlign = 'left'
  }
  return { el: c.el, draw }
}
