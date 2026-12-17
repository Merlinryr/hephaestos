import type { HudCtx, Panel } from './hud'
import { cameraBasis, indexOf } from '@heph/engine'
import { canvas2d, h, INK } from '../../utils/dom'

const PAGE = 200
const RADAR = 6000

/** A handle as slot index, plus its generation once the slot was reused: #3 or #3:1. */
export function tag(hd: number): string {
  return `#${indexOf(hd)}${hd >>> 24
    ? `:${hd >>> 24}`
    : ''}`
}

/** Material swatch: the packed RGBA8 colour (red in the low byte) as CSS. */
export const swatchOf = (m: number): string => `rgb(${m & 255} ${(m >> 8) & 255} ${(m >> 16) & 255})`

/** Top-down radar of entity positions with the camera, then the parent/child tree; click selects, double-click focuses. */
export function sceneGraphPanel({ engine, world, debug }: HudCtx): Panel {
  const scene = world.scene
  const api = debug!
  const radar = canvas2d('radar', 150)
  const search = h('input', 'num str')
  search.placeholder = 'filter mesh / #handle'
  search.addEventListener('keydown', e => e.stopPropagation())
  const info = h('p', 'dim')
  const tree = h('div', 'tree')
  const open = new Set<number>()
  let limit = PAGE
  let children = new Map<number, number[]>()
  let roots: number[] = []
  let points: { h: number, x: number, z: number }[] = []
  let seen = -1
  let age = 0
  let selected = -1
  let bounds = [0, 0, 1]
  const meshName = (id: number): string => Object.entries(world.meshes.names).find(([, v]) => v === id)?.[0] ?? `mesh ${id}`

  const index = (): void => {
    const all = scene.query()
    children = new Map()
    roots = []
    for (const hd of all) {
      const p = scene.get(hd)!.parent
      p === undefined
        ? roots.push(hd)
        : children.set(p, [
            ...(children.get(p) ?? []),
            hd,
          ])
    }
    locate(all)
    info.textContent = `${all.length} entities · ${roots.length} roots · ${Object.keys(world.meshes.names).length} meshes${all.length > RADAR
      ? ` · radar shows ${RADAR}`
      : ''}`
  }
  function locate(all = scene.query()): void {
    points = all.slice(0, RADAR).map((hd) => {
      const w = scene.get(hd)!.world
      return { h: hd, x: w[3]!, z: w[11]! }
    })
    const xs = points.map(p => p.x)
    const zs = points.map(p => p.z)
    const [cx, cz] = [(Math.min(...xs) + Math.max(...xs)) / 2 || 0, (Math.min(...zs) + Math.max(...zs)) / 2 || 0]
    bounds = [cx, cz, Math.max(1, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) * 0.6]
  }
  const row = (hd: number, depth: number): HTMLElement[] => {
    const inst = scene.get(hd)!
    const kids = children.get(hd) ?? []
    const fold = h('button', 'fold-btn', kids.length
      ? (open.has(hd)
          ? '▾'
          : '▸')
      : '·')
    fold.addEventListener('click', (e) => {
      e.stopPropagation()
      open.has(hd)
        ? open.delete(hd)
        : open.add(hd)
      render()
    })
    const sw = h('i', 'sw')
    sw.style.background = swatchOf(inst.material)
    const el = h('div', `tr${hd === selected
      ? ' sel'
      : ''}`, fold, sw, h('span', '', meshName(inst.mesh)), h('span', 'dim', ` ${tag(hd)}${kids.length
      ? ` (${kids.length})`
      : ''}`))
    el.style.paddingLeft = `${depth * 12}px`
    el.dataset.h = `${hd}`
    el.addEventListener('click', () => api.select(hd))
    el.addEventListener('dblclick', () => api.focus(hd))
    return [
      el,
      ...(open.has(hd)
        ? kids.flatMap(k => row(k, depth + 1))
        : []),
    ]
  }
  function render(): void {
    const q = search.value.trim().toLowerCase()
    const match = (hd: number): boolean => !q || tag(hd) === q || `#${hd}` === q || meshName(scene.get(hd)!.mesh).toLowerCase().includes(q)
    const shown = (q
      ? scene.query().filter(match)
      : roots).slice(0, limit)
    const total = q
      ? scene.query().filter(match).length
      : roots.length
    const rows = shown.flatMap(hd => row(hd, 0))
    if (total > limit) {
      const more = h('button', 'btn', `show ${Math.min(PAGE, total - limit)} more of ${total - limit}`)
      more.addEventListener('click', () => {
        limit += PAGE
        render()
      })
      rows.push(more)
    }
    tree.replaceChildren(...rows)
  }
  search.addEventListener('input', () => {
    limit = PAGE
    render()
  })
  const toRadar = (w: number, hh: number) => (x: number, z: number): [number, number] => [w / 2 + ((x - bounds[0]!) / bounds[2]!) * (Math.min(w, hh) / 2), hh / 2 + ((z - bounds[1]!) / bounds[2]!) * (Math.min(w, hh) / 2)]
  radar.el.addEventListener('click', (e) => {
    const map = toRadar(radar.el.clientWidth, radar.el.clientHeight)
    const best = points.map(p => ({
      p,
      d: Math.hypot(...map(p.x, p.z).map((v, i) => v - [e.offsetX, e.offsetY][i]!)),
    })).sort((a, b) => a.d - b.d)[0]
    if (best && best.d < 12)
      api.select(best.p.h)
  })

  return {
    body: h('div', '', radar.el, info, search, tree),
    tick() {
      const { g, w, h: hh } = radar.fit()
      const map = toRadar(w, hh)
      g.strokeStyle = INK.faint
      for (let i = 1; i < 8; i++) {
        g.beginPath()
        g.moveTo((w * i) / 8, 0)
        g.lineTo((w * i) / 8, hh)
        g.moveTo(0, (hh * i) / 8)
        g.lineTo(w, (hh * i) / 8)
        g.stroke()
      }
      g.strokeStyle = INK.dim
      g.beginPath()
      g.arc(w / 2, hh / 2, Math.max(1, Math.min(w, hh) / 2 - 4), 0, Math.PI * 2)
      g.stroke()
      g.fillStyle = INK.fg
      for (const p of points) {
        const [x, y] = map(p.x, p.z)
        g.fillRect(x - 1, y - 1, 2, 2)
      }
      const c = engine.camera
      const [cx, cy] = map(c.position[0], c.position[2])
      const { f } = cameraBasis(c)
      const spread = c.fovY / 2
      const yaw = Math.atan2(f[2], f[0])
      g.strokeStyle = INK.yel
      g.beginPath()
      g.moveTo(cx + Math.cos(yaw - spread) * 40, cy + Math.sin(yaw - spread) * 40)
      g.lineTo(cx, cy)
      g.lineTo(cx + Math.cos(yaw + spread) * 40, cy + Math.sin(yaw + spread) * 40)
      g.stroke()
      g.beginPath()
      g.arc(cx, cy, 6, 0, Math.PI * 2)
      g.stroke()
      const s = api.selected()
      if (scene.valid(s)) {
        const wm = scene.get(s)!.world
        const [x, y] = map(wm[3]!, wm[11]!)
        g.strokeStyle = INK.red
        g.beginPath()
        g.arc(x, y, 7, 0, Math.PI * 2)
        g.moveTo(x - 12, y)
        g.lineTo(x + 12, y)
        g.moveTo(x, y - 12)
        g.lineTo(x, y + 12)
        g.stroke()
      }
    },
    slow() {
      const s = api.selected()
      const changed = scene.count !== seen
      if (changed) {
        seen = scene.count
        index()
      }
      else if (++age % 4 === 0) {
        locate()
      }
      if (s !== selected) {
        selected = s
        for (let p = scene.valid(s)
          ? scene.get(s)!.parent
          : undefined; p !== undefined; p = scene.get(p)?.parent) open.add(p)
      }
      else if (!changed) {
        return
      }
      render()
      tree.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })
    },
  }
}
