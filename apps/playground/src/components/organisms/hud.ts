import type { Engine, Lighting, SceneGpu } from '@heph/engine'
import type { DebugApi, Stats } from '@heph/engine/debug'
import type { Box } from '../../utils/place'
import type { Rect } from '../molecules/window'
import { h, PHONE } from '../../utils/dom'
import { grid, overlap, place } from '../../utils/place'
import { button, toggle } from '../atoms/toggle'
import { hudWindow, raise } from '../molecules/window'
import { cameraPanel } from './camera-panel'
import { consolePanel } from './console-panel'
import { framegraphPanel } from './framegraph-panel'
import { inspectorPanel } from './inspector-panel'
import { memoryPanel } from './memory-panel'
import { passesPanel } from './passes-panel'
import { perfPanel } from './perf-panel'
import { renderPanel } from './render-panel'
import { sceneGraphPanel } from './scene-graph-panel'
import { scenesPanel } from './scenes-panel'
import { targetsPanel } from './targets-panel'
import { viewport } from './viewport'
import '../../hud.css'

export const HISTORY = 240
/** Samples at 10 Hz, newest last: the one source the graphs read. */
export interface History { fps: number[], frame: number[], cpu: number[], gpu: number[], vram: number[], heap: number[], pass: Map<string, number[]> }

export interface HudCtx {
  engine: Engine
  world: SceneGpu
  debug?: DebugApi | undefined
  lighting?: Lighting | undefined
  scenes: Record<string, () => Promise<unknown>>
  scene: string
  stats: () => Stats
  last: () => Stats
  history: History
  /** Opens the targets window on a graph texture. */
  inspect: (texture: string) => void
}

/** A window's content; `tick` runs every animation frame while it is open, `slow` at 4 Hz. */
export interface Panel { body: HTMLElement, tick?: () => void, slow?: () => void, show?: (arg: string) => void }

interface Entry { id: string, title: string, caption: string, rect: () => Rect, make: (ctx: HudCtx) => Panel, open?: boolean, debug?: boolean }

const W = (): number => innerWidth
const H = (): number => innerHeight
// Top of the window area: room for captions on wide screens, else below the (wrapping) dock and the viewport toolbar.
function T(): number {
  const dock = document.querySelector<HTMLElement>('.hud .dock')?.offsetHeight ?? 28
  return innerWidth >= 1280
    ? Math.max(64, dock + 36)
    : dock + 50
}
const ENTRIES: Entry[] = [
  {
    id: 'perf',
    title: 'Performance',
    caption: 'Frame timing / GPU · CPU',
    rect: () => ({
      x: 14,
      y: T(),
      w: 340,
      h: 372,
    }),
    make: perfPanel,
    open: true,
  },
  {
    id: 'passes',
    title: 'GPU profiler',
    caption: 'Passes / timestamp queries',
    rect: () => ({
      x: 14,
      y: T() + 412,
      w: 340,
      h: Math.max(260, H() - T() - 428),
    }),
    make: passesPanel,
    open: true,
  },
  {
    id: 'graph',
    title: 'Frame graph',
    caption: 'Resources / lifetimes',
    rect: () => ({
      x: 376,
      y: H() - 344,
      w: Math.min(900, W() - 700),
      h: 330,
    }),
    make: framegraphPanel,
  },
  {
    id: 'memory',
    title: 'Memory',
    caption: 'VRAM / heap · aliasing',
    rect: () => ({
      x: 376,
      y: T(),
      w: 360,
      h: 420,
    }),
    make: memoryPanel,
  },
  {
    id: 'targets',
    title: 'Render targets',
    caption: 'Inspection / passes · materials',
    rect: () => ({
      x: W() - 760,
      y: H() - 470,
      w: 440,
      h: 456,
    }),
    make: targetsPanel,
    debug: true,
  },
  {
    id: 'scene',
    title: 'Scene graph',
    caption: 'Hierarchy / entities',
    rect: () => ({
      x: W() - 304,
      y: T(),
      w: 290,
      h: 380,
    }),
    make: sceneGraphPanel,
    open: true,
    debug: true,
  },
  {
    id: 'inspector',
    title: 'Inspector',
    caption: 'Selection / transform',
    rect: () => ({
      x: W() - 304,
      y: T() + 420,
      w: 290,
      h: Math.max(300, H() - T() - 436),
    }),
    make: inspectorPanel,
    open: true,
    debug: true,
  },
  {
    id: 'scenes',
    title: 'Scenes',
    caption: 'Explorer / snapshots',
    rect: () => ({
      x: 376,
      y: T(),
      w: 560,
      h: 460,
    }),
    make: scenesPanel,
  },
  {
    id: 'camera',
    title: 'Camera',
    caption: 'Orbit / lens · views',
    rect: () => ({
      x: W() - 960,
      y: T(),
      w: 310,
      h: 560,
    }),
    make: cameraPanel,
    debug: true,
  },
  {
    id: 'render',
    title: 'Rendering',
    caption: 'Views / lighting · materials',
    rect: () => ({
      x: W() - 640,
      y: T(),
      w: 318,
      h: 600,
    }),
    make: renderPanel,
  },
  {
    id: 'console',
    title: 'Console',
    caption: 'Engine log / errors',
    rect: () => ({ x: 376, y: H() - 214, w: 560, h: 200 }),
    make: consolePanel,
  },
]
const OPEN = 'heph.hud.open'

/** Debug HUD: a dock of toggles, draggable windows (keys 1–0 toggle them, ` hides everything), viewport gizmos. */
export function hud(ctx: Omit<HudCtx, 'history' | 'inspect' | 'last'>): void {
  const root = h('div', 'hud')
  // Automated runs (benchmarks, goldens) start with the HUD off so it costs nothing.
  root.classList.toggle('off', navigator.webdriver)
  const history: History = {
    fps: [],
    frame: [],
    cpu: [],
    gpu: [],
    vram: [],
    heap: [],
    pass: new Map(),
  }
  let last = ctx.stats()
  const push = (a: number[], v: number): void => {
    a.push(v)
    if (a.length > HISTORY)
      a.shift()
  }
  setInterval(() => {
    if (root.classList.contains('off'))
      return
    const s = last = ctx.stats()
    push(history.fps, s.fps)
    push(history.frame, s.frameMs)
    push(history.cpu, s.cpuMs)
    push(history.gpu, s.gpuMs)
    push(history.vram, s.vramBytes / 2 ** 20)
    push(history.heap, ((performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 2 ** 20)
    for (const p of s.passes) {
      if (!history.pass.has(p.name))
        history.pass.set(p.name, [])
      push(history.pass.get(p.name)!, p.gpuMs)
    }
  }, 100)

  const full: HudCtx = {
    ...ctx,
    history,
    last: () => last,
    inspect: t => open('targets', t),
  }
  const available = ENTRIES.filter(e => !e.debug || ctx.debug)
  const opened = new Set<string>(JSON.parse(localStorage.getItem(OPEN) ?? 'null') ?? available.filter(e => e.open).map(e => e.id))
  const mobile = matchMedia(PHONE)
  const windows = new Map<string, { el: HTMLElement, panel: Panel, tog: ReturnType<typeof toggle>, win: ReturnType<typeof hudWindow> }>()
  // Below the dock, which wraps to two rows on tablets.
  const area = (): Box => {
    const top = (root.querySelector<HTMLElement>('.dock')?.offsetHeight ?? 28) + 8
    return {
      x: 8,
      y: top,
      w: innerWidth - 16,
      h: innerHeight - top - 8,
    }
  }
  const boxes = (except: string): Box[] => [...opened].filter(o => o !== except).map(o => windows.get(o)!.el).filter(el => !el.hidden).map(el => ({
    x: el.offsetLeft,
    y: el.offsetTop - 34,
    w: el.offsetWidth,
    h: el.offsetHeight + 34,
  }))
  // A window opened for the first time takes its default spot if free, else where it covers the open ones least (34 px leaves room for its caption).
  const fit = (id: string): void => {
    const { win } = windows.get(id)!
    const d = ENTRIES.find(e => e.id === id)!.rect()
    const a = area()
    // Shrunk to the screen (a landscape phone), kept on it.
    const [w, h] = [
      Math.min(d.w, a.w),
      Math.min(d.h, a.h - 34),
    ]
    const taken = boxes(id)
    const onScreen = d.x >= a.x - 8 && d.x + w <= a.x + a.w + 8 && d.y + h <= a.y + a.h + 8
    if (onScreen && !taken.some(b => overlap({ x: d.x, y: d.y - 34, w, h: h + 34 }, b)))
      return win.move(d.x, d.y, w, h)
    const p = place(w, h + 34, taken, a)
    win.move(p.x, p.y + 34, w, h)
  }

  const set = (id: string, on: boolean): void => {
    const w = windows.get(id)!
    if (on && mobile.matches)
      [...opened].filter(o => o !== id).forEach(o => set(o, false))
    on
      ? opened.add(id)
      : opened.delete(id)
    w.el.hidden = !on
    w.tog.set(on)
    if (on && !mobile.matches && !w.win.placed())
      fit(id)
    if (on) {
      raise(w.el)
      if (!root.classList.contains('off'))
        w.panel.slow?.()
    }
    localStorage.setItem(OPEN, JSON.stringify([...opened]))
  }
  function open(id: string, arg?: string): void {
    if (!windows.has(id))
      return
    set(id, true)
    if (arg)
      windows.get(id)!.panel.show?.(arg)
  }

  const dockItems = available.map((e, i) => {
    const key = i < 10
      ? `${(i + 1) % 10}`
      : ''
    const tog = toggle(on => set(e.id, on), `${key} ${e.id}`.trim())
    tog.el.title = `${e.title}${key && ` (${key})`}`
    const w = hudWindow(e.id, e.title, e.caption, e.rect(), () => set(e.id, false))
    // Shown by set(), so windows not yet laid out never count as taken space.
    w.el.hidden = true
    const panel = e.make(full)
    w.body.append(panel.body)
    root.append(w.el)
    windows.set(e.id, { el: w.el, panel, tog, win: w })
    return tog.el
  })
  const vp = viewport(full)
  root.append(vp.el)
  const vpTog = toggle(on => vp.el.hidden = !on, 'viewport')
  vpTog.set(true)

  const fps = h('b', 'dock-fps')
  const hudMs = h('span', 'dim')
  const cost = { frame: 0, slow: 0 }
  const clock = h('span', 'dim')
  const run = button('❚❚', () => {
    ctx.engine.status === 'running'
      ? ctx.engine.pause()
      : ctx.engine.resume()
  })
  run.title = 'Pause / resume rendering'
  const sim = button('sim', () => {
    const c = ctx.engine.clock
    c.status === 'running'
      ? c.pause()
      : c.resume()
  })
  sim.title = 'Pause / resume the simulation clock (rendering continues)'
  const step = button('▸|', () => ctx.engine.step(1))
  const arrange = button('arrange', () => {
    const order = available.map(e => e.id).filter(id => opened.has(id))
    order.forEach(id => windows.get(id)!.el.hidden = true)
    for (const id of order) {
      windows.get(id)!.el.hidden = false
      fit(id)
    }
    // Too many to fit at their sizes: equal grid cells instead, room left above each for its caption.
    if (order.some(id => boxes(id).some(b => overlap(b, {
      x: windows.get(id)!.el.offsetLeft,
      y: windows.get(id)!.el.offsetTop,
      w: windows.get(id)!.el.offsetWidth,
      h: windows.get(id)!.el.offsetHeight,
    })))) {
      const cap = matchMedia('(min-width: 1280px)').matches
        ? 34
        : 0
      grid(order.length, area()).forEach((c, i) => windows.get(order[i]!)!.win.move(c.x, c.y + cap, c.w, c.h - cap))
    }
  })
  arrange.title = 'Re-tile the open windows without overlap (a grid when they cannot all fit)'
  step.title = 'One fixed step and one frame'
  const dock = h('nav', 'dock', h('span', 'brand', h('i', 'sq'), 'HEPHAESTOS', h('span', 'dim', ` / ${ctx.scene}`)), h('span', 'dock-toggles', ...dockItems, vpTog.el), h('span', 'dock-right', fps, hudMs, clock, arrange, run, sim, step, button('hide `', () => root.classList.toggle('off'))))
  root.prepend(dock)
  // The viewport layer starts below the dock, however many rows it wraps to.
  const toggles = dock.querySelector<HTMLElement>('.dock-toggles')!
  // Phones: the window toggles open as a sheet from a dock button; picking one closes it.
  const menu = button('windows', () => dock.classList.toggle('menu'), 'menu-btn')
  dock.querySelector('.brand')!.after(menu)
  toggles.addEventListener('click', () => dock.classList.remove('menu'))
  const reflow = (): void => {
    dock.classList.remove('wrap')
    dock.classList.toggle('wrap', !mobile.matches && toggles.scrollWidth > toggles.clientWidth + 1)
    root.style.setProperty('--dock', `${dock.offsetHeight}px`)
  }
  document.body.append(root)
  addEventListener('resize', reflow)
  new ResizeObserver(reflow).observe(dock)
  reflow()
  for (const e of available) set(e.id, opened.has(e.id))

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey)
      return
    if (e.code === 'Backquote')
      root.classList.toggle('off')
    const d = /^Digit(\d)$/.exec(e.code)?.[1]
    const entry = d && available[(Number(d) + 9) % 10]
    if (entry)
      set(entry.id, !opened.has(entry.id))
  })

  const frame = (): void => {
    requestAnimationFrame(frame)
    if (root.classList.contains('off'))
      return
    const t0 = performance.now()
    for (const id of opened) windows.get(id)!.panel.tick?.()
    if (!vp.el.hidden)
      vp.tick()
    cost.frame += (performance.now() - t0 - cost.frame) * 0.05
  }
  requestAnimationFrame(frame)
  setInterval(() => {
    if (root.classList.contains('off'))
      return
    fps.textContent = `${last.fps} fps · ${last.frameMs.toFixed(1)} ms`
    fps.classList.toggle('over', last.gpuMs > last.budgetMs)
    const { engine } = ctx
    clock.textContent = `${engine.status} · sim ${engine.clock.status} · t ${engine.clock.time.toFixed(1)}s`
    run.textContent = engine.status === 'running'
      ? '❚❚'
      : '▶'
    sim.classList.toggle('on', engine.clock.status !== 'running')
    const t0 = performance.now()
    for (const id of opened) windows.get(id)!.panel.slow?.()
    cost.slow += (performance.now() - t0 - cost.slow) * 0.2
    // The HUD's own main-thread cost: per animation frame, plus the 4 Hz refresh spread over ~15 frames.
    const ms = cost.frame + cost.slow / 15
    hudMs.textContent = `hud ${ms.toFixed(2)} ms`
    hudMs.title = `HUD main-thread time: ${cost.frame.toFixed(3)} ms per frame + ${cost.slow.toFixed(2)} ms every 250 ms`
    hudMs.classList.toggle('over', ms > 1)
    root.dataset.costMs = ms.toFixed(3)
  }, 250)
}
