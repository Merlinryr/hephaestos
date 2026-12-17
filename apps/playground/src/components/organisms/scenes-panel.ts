import type { EntityJson } from '@heph/engine'
import type { HudCtx, Panel } from './hud'
import { canvas2d, h, INK } from '../../utils/dom'
import { button } from '../atoms/toggle'

interface Card { passes?: string[], entities?: EntityJson[], glb?: { asset: string }, procgen?: unknown[], lighting?: { hour?: number }, camera?: { mode?: string }, showcase?: string }

function colorOf(m: EntityJson['material']): string {
  return typeof m === 'string'
    ? m
    : INK.fg
}

/** Every scene file as a card (top-down entity plot, passes, tags); opening one reloads with ?scene=. Snapshots save and load the live scene. */
export function scenesPanel({ scenes, scene, debug }: HudCtx): Panel {
  const filter = h('input', 'num str')
  filter.placeholder = 'filter scenes / passes'
  filter.addEventListener('keydown', e => e.stopPropagation())
  const grid = h('div', 'cards')
  const status = h('p', 'dim')
  const go = (name: string): void => {
    const url = new URL(location.href)
    url.search = `?scene=${name}`
    location.href = url.href
  }
  const names = Object.keys(scenes).map(k => /([^/]+)\.json$/.exec(k)![1]!).sort()
  let loaded = false
  const load = async (): Promise<void> => {
    loaded = true
    for (const name of names) {
      const f = await scenes[`../scenes/${name}.json`]!() as Card
      const plot = canvas2d('plot', 76)
      const tags = [
        ...(f.glb
          ? [`glb ${f.glb.asset}`]
          : []),
        ...(f.procgen
          ? [`procgen ×${f.procgen.length}`]
          : []),
        ...(f.showcase
          ? [f.showcase]
          : []),
        ...(f.lighting?.hour !== undefined
          ? [`${f.lighting.hour}h`]
          : []),
        ...(f.camera?.mode
          ? [f.camera.mode]
          : []),
      ]
      const card = h('article', `card${name === scene
        ? ' on'
        : ''}`, h('header', '', h('b', '', name), h('span', 'dim', `${f.entities?.length ?? 0} ent`)), plot.el, h('div', 'tags', ...(f.passes ?? []).map(p => h('i', 'tag', p)), ...tags.map(t => h('i', 'tag alt', t))))
      card.dataset.search = `${name} ${(f.passes ?? []).join(' ')} ${tags.join(' ')}`.toLowerCase()
      card.addEventListener('click', () => go(name))
      card.title = `open ${name}`
      grid.append(card)
      requestAnimationFrame(() => {
        const { g, w, h: hh } = plot.fit()
        const pts = (f.entities ?? []).map(e => ({
          p: e.transform?.pos ?? [0, 0, 0],
          s: e.transform?.scale ?? 1,
          c: colorOf(e.material),
        }))
        const extent = Math.max(1, ...pts.map(({ p, s }) => Math.max(Math.abs(p[0]), Math.abs(p[2])) + s / 2))
        const k = (Math.min(w, hh) / 2 - 6) / extent
        g.strokeStyle = INK.faint
        g.beginPath()
        g.moveTo(w / 2, 0)
        g.lineTo(w / 2, hh)
        g.moveTo(0, hh / 2)
        g.lineTo(w, hh / 2)
        g.stroke()
        for (const { p, s, c } of pts) {
          g.strokeStyle = c
          g.fillStyle = c
          const [x, y, r] = [
            w / 2 + p[0] * k,
            hh / 2 + p[2] * k,
            Math.max(1.5, (s * k) / 2),
          ]
          r > 6
            ? g.strokeRect(x - r, y - r, r * 2, r * 2)
            : g.fillRect(x - r / 2, y - r / 2, r, r)
        }
        if (!pts.length) {
          g.fillStyle = INK.dim
          g.font = '10px ui-monospace, monospace'
          g.fillText(f.glb
            ? 'glb asset'
            : f.procgen ? 'procedural' : 'no entities', 6, hh - 6)
        }
      })
    }
  }
  filter.addEventListener('input', () => {
    const q = filter.value.toLowerCase()
    for (const c of grid.children as HTMLCollectionOf<HTMLElement>) c.hidden = !c.dataset.search!.includes(q)
  })
  const file = h('input')
  file.type = 'file'
  file.accept = '.json'
  file.hidden = true
  file.addEventListener('change', async () => {
    const f = file.files?.[0]
    if (f && debug) {
      debug.load(JSON.parse(await f.text()))
      status.textContent = `loaded ${f.name}`
    }
  })
  const snap = debug
    ? h('div', 'btns', button('save snapshot', () => {
        const blob = new Blob([
          JSON.stringify(debug.save(), null, 2),
        ], { type: 'application/json' })
        Object.assign(h('a'), {
          href: URL.createObjectURL(blob),
          download: `${scene}-snapshot.json`,
        }).click()
      }), button('copy json', () => void navigator.clipboard.writeText(JSON.stringify(debug.save())).then(() => status.textContent = 'snapshot copied')), button('load snapshot', () => file.click()), button('reload', () => location.reload()), file)
    : h('p', 'dim', 'snapshots need a scene with entities')
  return {
    body: h('div', '', h('div', 'row-label', h('span', 'dim', `current: ${scene}`), filter), snap, status, grid),
    slow() {
      if (!loaded)
        void load()
    },
  }
}
