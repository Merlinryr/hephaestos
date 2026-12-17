import { canvas2d, drag, INK } from '../../utils/dom'

/** Leva-style joystick for two vector axes: drag the reticle; each pixel moves the value by `step`, it springs back on release. */
export function pad(labels: [string, string], step: number, delta: (dx: number, dy: number) => void): { el: HTMLElement, draw: (values: [number, number]) => void } {
  const c = canvas2d('pad', 92)
  let at: [number, number] = [0, 0]
  let shown: [number, number] = [0, 0]
  const draw = (values: [number, number] = shown): void => {
    shown = values
    const { g, w, h } = c.fit()
    g.strokeStyle = INK.faint
    g.lineWidth = 1
    for (let x = 0; x <= w; x += 12) {
      g.beginPath()
      g.moveTo(x + 0.5, 0)
      g.lineTo(x + 0.5, h)
      g.stroke()
    }
    for (let y = 0; y <= h; y += 12) {
      g.beginPath()
      g.moveTo(0, y + 0.5)
      g.lineTo(w, y + 0.5)
      g.stroke()
    }
    const [cx, cy] = [w / 2 + at[0], h / 2 + at[1]]
    g.strokeStyle = INK.dim
    g.setLineDash([2, 3])
    g.beginPath()
    g.moveTo(w / 2, h / 2)
    g.lineTo(cx, cy)
    g.stroke()
    g.setLineDash([])
    g.strokeStyle = INK.fg
    g.beginPath()
    g.arc(cx, cy, 8, 0, Math.PI * 2)
    g.moveTo(cx - 13, cy)
    g.lineTo(cx + 13, cy)
    g.moveTo(cx, cy - 13)
    g.lineTo(cx, cy + 13)
    g.stroke()
    g.fillStyle = INK.fg
    g.fillRect(w / 2 - 2, h / 2 - 2, 4, 4)
    g.font = '10px ui-monospace, monospace'
    g.fillStyle = INK.dim
    g.fillText(`${labels[0]} ${values[0].toFixed(2)}`, 4, h - 4)
    g.fillText(`${labels[1]} ${values[1].toFixed(2)}`, 4, 11)
  }
  drag(c.el, (dx, dy, e) => {
    const k = step * (e.shiftKey ? 10 : 1)
    at = [
      Math.max(-c.el.clientWidth / 2, Math.min(c.el.clientWidth / 2, at[0] + dx)),
      Math.max(-46, Math.min(46, at[1] + dy)),
    ]
    delta(dx * k, -dy * k)
    draw()
  }, undefined, () => {
    at = [0, 0]
    draw()
  })
  return { el: c.el, draw }
}
