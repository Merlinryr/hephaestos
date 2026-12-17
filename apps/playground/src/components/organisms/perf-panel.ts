import type { HudCtx, Panel } from './hud'
import { canvas2d, h, INK } from '../../utils/dom'
import { gauge } from '../atoms/gauge'
import { graph } from '../atoms/graph'

/** Frame, CPU and GPU ms against the budget; budget gauges; draw, dispatch and culling counters with a culling ring. */
export function perfPanel({ history, last }: HudCtx): Panel {
  const big = h('b', 'big')
  const sub = h('span', 'dim')
  const times = graph([
    { label: 'frame', color: INK.fg, values: history.frame },
    { label: 'cpu', color: INK.blu, values: history.cpu },
    { label: 'gpu', color: INK.yel, values: history.gpu },
  ], { height: 92, unit: 'ms' })
  const fps = graph([
    { label: 'fps', color: INK.grn, values: history.fps },
  ], { height: 34, min: 60, fill: true })
  const gauges = [
    gauge('gpu / budget'),
    gauge('cpu / budget'),
    gauge('overlay'),
    gauge('render scale'),
  ]
  const blocks = h('span', 'blocks', ...Array.from({ length: 24 }, () => h('i')))
  const ring = canvas2d('ring', 84)
  const counts = h('dl', 'counts')
  const body = h('div', 'perf', h('div', 'perf-head', big, sub), times.el, fps.el, h('div', 'row-label', h('span', 'dim', 'gpu budget'), h('span', 'bracket', '[', blocks, ']')), h('div', 'gauges', ...gauges.map(g => g.el)), h('div', 'cull', ring.el, counts))
  return {
    body,
    tick() {
      times.draw()
      fps.draw()
    },
    slow() {
      const s = last()
      big.textContent = `${s.fps}`
      sub.textContent = ` fps  ${s.frameMs.toFixed(2)} ms · tier ${s.tier} · ${(s.renderScale * 100).toFixed(0)}% scale`
      gauges[0]!.set(s.gpuMs / s.budgetMs, `${s.gpuMs.toFixed(2)}`)
      gauges[1]!.set(s.cpuMs / s.budgetMs, `${s.cpuMs.toFixed(2)}`)
      gauges[2]!.set(s.overlayMs / s.overlayBudgetMs, `${s.overlayMs.toFixed(2)}`)
      gauges[3]!.set(s.renderScale, `${s.renderScale.toFixed(2)}`)
      const lit = Math.round((s.gpuMs / s.budgetMs) * 24)
      ;[...blocks.children].forEach((b, i) => b.className = i < lit
        ? (lit > 24 || i >= 20
            ? 'on over'
            : 'on')
        : '')
      const rows: [string, number, string][] = [
        ['draws', s.cpuDrawCalls, INK.fg],
        ['dispatches', s.dispatches, INK.fg],
        ['instances', s.instances, INK.fg],
        ['visible', s.visible, INK.grn],
        ['frustum −', s.frustumCulled, INK.yel],
        ['occluded −', s.occlusionCulled, INK.red],
      ]
      counts.replaceChildren(...rows.flatMap(([k, v, c]) => [
        h('dt', 'dim', k),
        Object.assign(h('dd', '', v.toLocaleString()), { style: `color:${c}` }),
      ]))
      const { g, w, h: hh } = ring.fit()
      const parts: [number, string][] = [
        [s.visible, INK.grn],
        [s.frustumCulled, INK.yel],
        [s.occlusionCulled, INK.red],
      ]
      const total = parts.reduce((a, [v]) => a + v, 0) || 1
      const [x, y, r] = [
        w / 2,
        hh / 2,
        Math.max(15, Math.min(w, hh) / 2 - 6),
      ]
      let a = -Math.PI / 2
      g.lineWidth = 6
      for (const [v, c] of parts) {
        const b = a + (v / total) * Math.PI * 2
        g.strokeStyle = c
        g.beginPath()
        g.arc(x, y, r - 4, a, b)
        g.stroke()
        g.fillStyle = c
        g.beginPath()
        g.arc(x + Math.cos(b) * (r - 4), y + Math.sin(b) * (r - 4), 2.5, 0, Math.PI * 2)
        g.fill()
        a = b
      }
      g.lineWidth = 1
      g.strokeStyle = INK.dim
      g.setLineDash([1, 3])
      g.beginPath()
      g.arc(x, y, r - 14, 0, Math.PI * 2)
      g.stroke()
      g.setLineDash([])
      g.fillStyle = INK.fg
      g.font = '10px ui-monospace, monospace'
      g.textAlign = 'center'
      g.fillText(`${Math.round((s.visible / total) * 100)}%`, x, y + 4)
      g.textAlign = 'left'
    },
  }
}
