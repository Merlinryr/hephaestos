import type { HudCtx, Panel } from './hud'
import { canvas2d, h, INK } from '../../utils/dom'
import { segmented, toggle } from '../atoms/toggle'

const OVERLAY = /^debug\.|^view\./

/** Per-pass GPU timeline across the budget, then one row per pass: on/off, ms, budget bar and a sparkline. Names open their output. */
export function passesPanel({ engine, history, last, inspect }: HudCtx): Panel {
  const strip = canvas2d('strip', 30)
  const note = h('p', 'note')
  const list = h('div', 'passes')
  let order = 'frame'
  let current = new Set<string>()
  const rows = new Map<string, { el: HTMLElement, tog: ReturnType<typeof toggle>, ms: HTMLElement, fill: HTMLElement, spark: ReturnType<typeof canvas2d> }>()
  let segments: { name: string, x: number, w: number }[] = []
  const sort = segmented(['frame', 'gpu', 'cpu'], (v) => {
    order = v
    rows.clear()
    list.replaceChildren()
  })
  sort.set(order)
  let hover = ''
  strip.el.addEventListener('pointermove', (e) => {
    hover = segments.find(s => e.offsetX >= s.x && e.offsetX < s.x + s.w)?.name ?? ''
    strip.el.title = hover
  })
  strip.el.addEventListener('click', () => hover && output(hover))
  function output(pass: string): void {
    const p = engine.graph.dump().passes.find(q => q.name === pass)
    const res = engine.graph.dump().resources
    const tex = p?.writes.map(w => w.split('@')[0]!).find(w => res[w]?.format)
    if (tex)
      inspect(tex)
  }

  return {
    body: h('div', '', h('div', 'row-label', h('span', 'dim', 'sort'), sort.el), strip.el, note, list),
    tick() {
      const s = last()
      const { g, w, h: hh } = strip.fit()
      const scale = w / Math.max(s.budgetMs, s.gpuMs)
      let x = 0
      segments = []
      s.passes.filter(p => current.has(p.name)).forEach((p, i) => {
        const pw = p.gpuMs * scale
        segments.push({ name: p.name, x, w: pw })
        g.fillStyle = p.overlay
          ? INK.yel
          : p.name === hover
            ? INK.fg
            : i % 2
              ? '#9a9a9a'
              : '#d6d6d6'
        g.fillRect(x, 6, Math.max(0, pw - 1), hh - 12)
        if (pw > 46) {
          g.fillStyle = '#000'
          g.font = '9px ui-monospace, monospace'
          g.fillText(p.name.slice(0, Math.floor(pw / 6)), x + 3, hh / 2 + 3)
        }
        x += pw
      })
      g.strokeStyle = INK.red
      g.beginPath()
      g.moveTo(Math.round(s.budgetMs * scale) - 0.5, 0)
      g.lineTo(Math.round(s.budgetMs * scale) - 0.5, hh)
      g.stroke()
      g.fillStyle = INK.dim
      g.font = '9px ui-monospace, monospace'
      g.fillText(`${s.gpuMs.toFixed(2)} / ${s.budgetMs} ms`, 2, hh)
      for (const [name, r] of rows) {
        const v = history.pass.get(name) ?? []
        const c = r.spark.fit()
        const peak = Math.max(0.05, ...v)
        c.g.strokeStyle = OVERLAY.test(name)
          ? INK.yel
          : INK.fg
        c.g.beginPath()
        v.slice(-80).forEach((y, i, a) => c.g.lineTo(c.w - (a.length - 1 - i) * (c.w / 79), c.h - 1 - (y / peak) * (c.h - 2)))
        c.g.stroke()
      }
    },
    slow() {
      const s = last()
      const off = engine.graph.dump().disabled
      const timed = new Map(s.passes.map(p => [p.name, p]))
      note.textContent = s.passes.length && s.passes.every(p => !p.gpuMs) && s.gpuMs
        ? 'per-pass GPU time needs the timestamp-query feature: only the frame total is measured'
        : ''
      let names = engine.graph.passes.map(p => p.name)
      if (order !== 'frame') {
        names = names.sort((a, b) => (timed.get(b)?.[order === 'gpu'
          ? 'gpuMs'
          : 'cpuMs'] ?? 0) - (timed.get(a)?.[order === 'gpu'
          ? 'gpuMs'
          : 'cpuMs'] ?? 0))
      }
      for (const name of names) {
        if (!rows.has(name)) {
          const tog = toggle(() => engine.graph.toggle(name))
          const ms = h('span', 'ms')
          const fill = h('span')
          const spark = canvas2d('spark', 14)
          const label = h('button', 'link', name)
          label.addEventListener('click', () => output(name))
          const el = h('div', 'pass', tog.el, label, ms, h('span', 'bar', fill), spark.el)
          rows.set(name, { el, tog, ms, fill, spark })
        }
        const r = rows.get(name)!
        const t = timed.get(name)
        const budget = t?.overlay ? s.overlayBudgetMs : s.budgetMs
        r.tog.set(!off.includes(name))
        r.el.classList.toggle('off', off.includes(name))
        r.ms.textContent = `${(t?.gpuMs ?? 0).toFixed(3)} / ${(t?.cpuMs ?? 0).toFixed(2)}`
        r.fill.style.width = `${Math.min(100, ((t?.gpuMs ?? 0) / budget) * 100)}%`
        r.el.classList.toggle('over', !!t?.overlay && (t.gpuMs > s.overlayBudgetMs))
      }
      // Only this frame's passes, in order (a capture's one-frame pass drops out again).
      list.replaceChildren(...names.map(n => rows.get(n)!.el))
      current = new Set(names)
    },
  }
}
