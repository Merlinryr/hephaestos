import type { HudCtx, Panel } from './hud'
import { h, INK } from '../../utils/dom'
import { bytes } from '../../utils/format'

const NS = 'http://www.w3.org/2000/svg'
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, `${v}`)
  if (text)
    el.textContent = text
  return el
}
const base = (n: string): string => n.split('@')[0]!

/** Monitor-style frame graph: passes are columns, resources are lanes spanning their lifetime; ● writes, ○ reads. Click a lane to inspect it. */
export function framegraphPanel({ engine, inspect }: HudCtx): Panel {
  const host = h('div', 'fg')
  const info = h('p', 'dim')
  let seen = ''
  const draw = (): void => {
    const d = engine.graph.dump()
    const key = JSON.stringify([d.passes, d.disabled, d.renderSize])
    if (key === seen)
      return
    seen = key
    const lanes: string[] = []
    for (const p of d.passes) {
      for (const n of [
        ...p.reads,
        ...p.writes,
      ].map(base)) {
        if (!lanes.includes(n) && d.resources[n])
          lanes.push(n)
      }
    }
    const [L, T, CW, RH] = [170, 92, 22, 18]
    const width = L + d.passes.length * CW + 20
    const height = T + lanes.length * RH + 10
    const root = svg('svg', {
      width,
      height,
      viewBox: `0 0 ${width} ${height}`,
      class: 'fg-svg',
    })
    // Column grid and rotated pass names.
    d.passes.forEach((p, i) => {
      const x = L + i * CW + CW / 2
      const g = svg('g', { 'class': `col${d.disabled.includes(p.name)
        ? ' off'
        : ''}`, 'data-pass': p.name })
      g.append(svg('rect', {
        x: x - CW / 2,
        y: 0,
        width: CW,
        height,
        fill: 'transparent',
      }))
      g.append(svg('line', {
        x1: x,
        y1: T - 6,
        x2: x,
        y2: height,
        stroke: INK.faint,
      }))
      g.append(svg('text', {
        x,
        y: T - 10,
        transform: `rotate(-60 ${x} ${T - 10})`,
        fill: p.kind === 'compute'
          ? INK.blu
          : INK.fg,
      }, p.name))
      g.append(svg('title', {}, `${p.name} (${p.kind})\nreads ${p.reads.join(', ') || '—'}\nwrites ${p.writes.join(', ') || '—'}`))
      root.append(g)
    })
    lanes.forEach((n, j) => {
      const r = d.resources[n]!
      const y = T + j * RH + RH / 2
      const used = d.passes.map((p, i) => ({
        i,
        w: p.writes.map(base).includes(n),
        r: p.reads.map(base).includes(n),
      })).filter(u => u.w || u.r)
      const [a, b] = [used[0]!.i, used.at(-1)!.i]
      const g = svg('g', { class: 'lane' })
      g.append(svg('rect', {
        x: 0,
        y: y - RH / 2,
        width,
        height: RH,
        fill: 'transparent',
      }))
      g.append(svg('text', {
        x: 4,
        y: y + 3,
        fill: r.format ? INK.fg : INK.dim,
      }, n.length > 22
        ? `${n.slice(0, 21)}…`
        : n))
      g.append(svg('text', {
        'x': L - 8,
        'y': y + 3,
        'fill': INK.dim,
        'text-anchor': 'end',
      }, `#${r.slot}`))
      const color = r.lifetime === 'history'
        ? INK.pink
        : r.lifetime === 'persistent'
          ? INK.blu
          : INK.fg
      g.append(svg('line', {
        'x1': L + a * CW + CW / 2,
        'y1': y,
        'x2': L + b * CW + CW / 2,
        'y2': y,
        'stroke': color,
        'stroke-width': 1.5,
      }))
      for (const u of used) {
        const x = L + u.i * CW + CW / 2
        if (u.r) {
          g.append(svg('circle', {
            cx: x,
            cy: y,
            r: 5,
            fill: 'none',
            stroke: INK.yel,
          }))
        }
        if (u.w)
          g.append(svg('circle', { cx: x, cy: y, r: 3, fill: color }))
      }
      g.append(svg('title', {}, `${n}\n${r.lifetime} · slot ${r.slot} · ${bytes(r.bytes ?? 0)}${r.format
        ? `\n${r.format} ${r.size?.join('×')}`
        : ' · buffer'}`))
      if (r.format)
        g.addEventListener('click', () => inspect(n))
      root.append(g)
    })
    host.replaceChildren(root)
    info.textContent = `${d.passes.length} passes · ${lanes.length} resources · ${d.aliases.length} alias groups · ${bytes(d.memoryBytes)} · render ${d.renderSize.join('×')} → ${d.outputSize.join('×')}${d.culled.length
      ? ` · culled ${d.culled.join(', ')}`
      : ''}`
  }
  return {
    body: h('div', '', h('p', 'legend', h('i', 'k-w'), 'write ', h('i', 'k-r'), 'read ', h('i', 'k-t'), 'transient ', h('i', 'k-h'), 'history ', h('i', 'k-p'), 'persistent ', h('span', 'dim', '· compute passes in blue')), info, host),
    slow: draw,
  }
}
