import type { Camera, Engine } from '@heph/engine'
import { cameraBasis } from '@heph/engine'
import { canvas2d, drag, INK } from '../../utils/dom'

type Vec3 = [number, number, number]
interface Aim { aim: (p: Partial<Camera>) => void, goal: () => Camera }

const AXES: { v: Vec3, label: string, color: string, view: [number, number] }[] = [
  {
    v: [1, 0, 0],
    label: 'X',
    color: INK.red,
    view: [Math.PI / 2, 0],
  },
  {
    v: [0, 1, 0],
    label: 'Y',
    color: INK.grn,
    view: [0, -Math.PI / 2 + 0.01],
  },
  {
    v: [0, 0, 1],
    label: 'Z',
    color: INK.blu,
    view: [0, 0],
  },
]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Orientation sphere: three great circles and the ±axes in camera space. Drag orbits, a click on an axis end looks along it. */
export function axisWidget(engine: Engine, ctl: Aim, size: number): { el: HTMLCanvasElement, draw: () => void } {
  const c = canvas2d('axis', size)
  c.el.style.width = `${size}px`
  let ends: { x: number, y: number, view: [number, number] }[] = []
  let moved = false
  const draw = (): void => {
    const { g, w, h } = c.fit()
    const { s, u, f } = cameraBasis(engine.camera)
    const [cx, cy, r] = [
      w / 2,
      h / 2,
      Math.max(1, Math.min(w, h) / 2 - 14),
    ]
    const p = (v: Vec3): [number, number, number] => [
      cx + dot(v, s) * r,
      cy - dot(v, u) * r,
      dot(v, f),
    ]
    g.strokeStyle = INK.faint
    g.beginPath()
    g.arc(cx, cy, r, 0, Math.PI * 2)
    g.stroke()
    // Great circles, back halves dashed.
    AXES.forEach(({ color }, i) => {
      const [a, b] = [AXES[(i + 1) % 3]!.v, AXES[(i + 2) % 3]!.v]
      for (const back of [true, false]) {
        g.strokeStyle = color
        g.globalAlpha = back ? 0.25 : 0.8
        g.setLineDash(back
          ? [2, 3]
          : [])
        g.beginPath()
        for (let k = 0; k <= 64; k++) {
          const t = (k / 64) * Math.PI * 2
          const q = p([a[0] * Math.cos(t) + b[0] * Math.sin(t), a[1] * Math.cos(t) + b[1] * Math.sin(t), a[2] * Math.cos(t) + b[2] * Math.sin(t)])
          if ((q[2] > 0) === back)
            g.lineTo(q[0], q[1])
          else g.moveTo(q[0], q[1])
        }
        g.stroke()
      }
    })
    g.globalAlpha = 1
    g.setLineDash([])
    ends = []
    const tips = AXES.flatMap(a => [1, -1].map(sign => ({
      ...a,
      sign,
      q: p(a.v.map(x => x * sign) as Vec3),
    }))).sort((a, b) => b.q[2] - a.q[2])
    g.font = '10px ui-monospace, monospace'
    g.textAlign = 'center'
    for (const t of tips) {
      g.strokeStyle = t.color
      g.globalAlpha = t.q[2] > 0
        ? 0.45
        : 1
      g.beginPath()
      g.moveTo(cx, cy)
      g.lineTo(t.q[0], t.q[1])
      if (t.sign > 0)
        g.stroke()
      g.beginPath()
      g.arc(t.q[0], t.q[1], 8, 0, Math.PI * 2)
      g.fillStyle = t.sign > 0
        ? t.color
        : '#000'
      g.fill()
      g.stroke()
      g.fillStyle = t.sign > 0
        ? '#000'
        : t.color
      g.fillText(t.sign > 0
        ? t.label
        : `-${t.label}`, t.q[0], t.q[1] + 3.5)
      ends.push({
        x: t.q[0],
        y: t.q[1],
        view: t.sign > 0
          ? t.view
          : [t.view[0] + (t.label === 'Y'
              ? 0
              : Math.PI), -t.view[1]],
      })
    }
    g.globalAlpha = 1
    g.textAlign = 'left'
    g.fillStyle = INK.fg
    g.fillRect(cx - 2, cy - 2, 4, 4)
  }
  drag(c.el, (dx, dy) => {
    moved = true
    const goal = ctl.goal()
    ctl.aim({
      yaw: goal.yaw - dx * 0.01,
      pitch: Math.max(-1.56, Math.min(1.56, goal.pitch - dy * 0.01)),
    })
  }, () => {
    moved = false
  })
  c.el.addEventListener('click', (e) => {
    if (moved)
      return
    // Last drawn is nearest the viewer.
    const hit = [...ends].reverse().find(t => Math.hypot(t.x - e.offsetX, t.y - e.offsetY) < 10)
    if (hit) {
      const mode = ctl.goal().mode
      ctl.aim({
        yaw: hit.view[0],
        pitch: hit.view[1],
        ...(mode === 'top' && { mode: 'orbit' }),
      })
    }
  })
  return { el: c.el, draw }
}
