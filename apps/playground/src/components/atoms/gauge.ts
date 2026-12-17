import { canvas2d, h, INK } from '../../utils/dom'

/** A radial monitor: ticked ring, an arc to `t` (red past 1) ending in a ringed dot, the value in the middle. */
export function gauge(label: string): { el: HTMLElement, set: (t: number, text: string) => void } {
  const c = canvas2d('gauge', 84)
  return {
    el: h('figure', 'gauge-f', c.el, h('figcaption', 'dim', label)),
    set(t, text) {
      const { g, w, h: hh } = c.fit()
      const [x, y, r] = [
        w / 2,
        hh / 2,
        Math.max(12, Math.min(w, hh) / 2 - 6),
      ]
      const a0 = -Math.PI / 2
      const a = a0 + Math.min(1, t) * Math.PI * 2
      g.strokeStyle = INK.dim
      g.lineWidth = 1
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.stroke()
      for (let i = 0; i < 36; i++) {
        const b = (i / 36) * Math.PI * 2
        const l = i % 9
          ? 3
          : 7
        g.beginPath()
        g.moveTo(x + Math.cos(b) * r, y + Math.sin(b) * r)
        g.lineTo(x + Math.cos(b) * (r - l), y + Math.sin(b) * (r - l))
        g.stroke()
      }
      g.setLineDash([1, 3])
      g.beginPath()
      g.arc(x, y, r * 0.62, 0, Math.PI * 2)
      g.stroke()
      g.setLineDash([])
      const over = t > 1
      g.strokeStyle = over ? INK.red : INK.yel
      g.lineWidth = 3
      g.beginPath()
      g.arc(x, y, r - 11, a0, a)
      g.stroke()
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + Math.cos(a) * (r - 11), y + Math.sin(a) * (r - 11))
      g.stroke()
      g.fillStyle = over ? INK.red : INK.yel
      g.beginPath()
      g.arc(x + Math.cos(a) * (r - 11), y + Math.sin(a) * (r - 11), 3.5, 0, Math.PI * 2)
      g.fill()
      g.beginPath()
      g.arc(x + Math.cos(a) * (r - 11), y + Math.sin(a) * (r - 11), 7, 0, Math.PI * 2)
      g.stroke()
      g.fillStyle = INK.fg
      g.font = '11px ui-monospace, monospace'
      g.textAlign = 'center'
      g.fillText(text, x, y + 4)
      g.textAlign = 'left'
    },
  }
}
