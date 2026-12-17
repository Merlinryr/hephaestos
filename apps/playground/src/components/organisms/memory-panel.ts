import type { HudCtx, Panel } from './hud'
import { h, INK } from '../../utils/dom'
import { bytes } from '../../utils/format'
import { graph } from '../atoms/graph'

/** VRAM and JS heap over time, resources by size and the alias slots they share. */
export function memoryPanel({ engine, world, history, inspect }: HudCtx): Panel {
  const heapKnown = 'memory' in performance
  const g = graph([
    { label: 'vram', color: INK.yel, values: history.vram },
    ...(heapKnown
      ? [
          { label: 'js heap', color: INK.blu, values: history.heap },
        ]
      : []),
  ], { height: 80, unit: 'MiB', fill: true })
  const totals = h('dl', 'counts')
  const slots = h('div', 'slots')
  const list = h('div', 'res')
  let seen = ''
  return {
    body: h('div', '', g.el, totals, h('h4', '', 'alias slots'), slots, h('h4', '', 'resources'), list),
    tick: g.draw,
    slow() {
      const d = engine.graph.dump()
      const res = Object.entries(d.resources).sort((a, b) => (b[1].bytes ?? 0) - (a[1].bytes ?? 0))
      const rows: [string, string][] = [
        [
          'graph',
          bytes(d.memoryBytes),
        ],
        ['resources', `${res.length} in ${new Set(res.map(([, r]) => r.slot)).size} slots`],
        ['aliased', `${d.aliases.flat().length} share ${d.aliases.length} slots`],
        ['instances', `${world.scene.count} / ${world.scene.capacity}`],
        [
          'js heap',
          heapKnown
            ? `${history.heap.at(-1)?.toFixed(1)} MiB`
            : 'n/a (Chromium only)',
        ],
      ]
      totals.replaceChildren(...rows.flatMap(([k, v]) => [
        h('dt', 'dim', k),
        h('dd', '', v),
      ]))
      const key = JSON.stringify(res)
      if (key === seen)
        return
      seen = key
      const peak = Math.max(1, ...res.map(([, r]) => r.bytes ?? 0))
      const bySlot = new Map<number, string[]>()
      for (const [n, r] of res) {
        bySlot.set(r.slot, [
          ...(bySlot.get(r.slot) ?? []),
          n,
        ])
      }
      slots.replaceChildren(...[...bySlot].sort((a, b) => a[0] - b[0]).map(([slot, names]) => {
        const b = d.resources[names[0]!]!.bytes ?? 0
        const cell = h('span', `slot${names.length > 1
          ? ' shared'
          : ''}`, h('b', '', `${slot}`), ...names.map(n => h('i', '', n)))
        cell.style.flexGrow = `${Math.max(1, Math.sqrt(b / peak) * 6)}`
        cell.title = `slot ${slot} · ${bytes(b)}\n${names.join('\n')}`
        return cell
      }))
      list.replaceChildren(...res.map(([n, r]) => {
        const fill = h('span')
        fill.style.width = `${((r.bytes ?? 0) / peak) * 100}%`
        const name = h('button', 'link', n)
        if (r.format)
          name.addEventListener('click', () => inspect(n))
        else name.disabled = true
        return h('div', 'res-row', name, h('span', 'dim', r.format
          ? `${r.format} ${r.size?.join('×')}`
          : 'buffer'), h('span', 'ms', bytes(r.bytes ?? 0)), h('span', 'bar', fill))
      }))
    },
  }
}
