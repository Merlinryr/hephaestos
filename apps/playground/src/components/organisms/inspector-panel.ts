import type { HudCtx, Panel } from './hud'
import { h } from '../../utils/dom'
import { eulerToQuat, quatToEuler } from '../../utils/euler'
import { button } from '../atoms/toggle'
import { controls } from '../molecules/controls'
import { swatchOf, tag } from './scene-graph-panel'

/** The selection: transform (vectors with joysticks, Euler degrees, scale), gizmo mode, world matrix, and edit actions. */
export function inspectorPanel({ world, debug }: HudCtx): Panel {
  const scene = world.scene
  const api = debug!
  const g = api.gizmo
  const head = h('div', 'insp-head')
  const matrix = h('pre', 'matrix')
  let timer = 0
  let grouping = false
  const sel = (): number => api.selected()
  const live = (): boolean => scene.valid(sel())
  const t = () => scene.get(sel())!.transform
  let held = false
  const close = (): void => {
    if (grouping)
      scene.end()
    grouping = false
  }
  // A drag (scrub, joystick, colour) is one undo step; typed and arrow-key edits group until a 400 ms pause.
  const grouped = (fn: () => void): void => {
    if (!live())
      return
    if (!grouping) {
      scene.begin()
      grouping = true
    }
    fn()
    clearTimeout(timer)
    timer = window.setTimeout(() => held || close(), 400)
  }
  addEventListener('pointerup', () => {
    held = false
    close()
  })
  const edit = (change: (x: ReturnType<typeof t>) => void): void => grouped(() => {
    const x = t()
    change(x)
    scene.setTransform(sel(), x)
  })
  const mat = (): number => live()
    ? scene.get(sel())!.material
    : 0
  // Keep the high bits (vertex AO and the rest), replace colour or surface id.
  const setMat = (m: number): void => grouped(() => scene.setMaterial(sel(), m >>> 0))
  const tools = controls({
    gizmo: {
      type: 'select',
      options: ['translate', 'rotate', 'scale'],
      buttons: true,
      get: () => g.mode,
      set: v => g.mode = v as typeof g.mode,
    },
    space: {
      type: 'select',
      options: ['world', 'local'],
      buttons: true,
      get: () => g.space,
      set: v => g.space = v as typeof g.space,
    },
    snap: {
      type: 'bool',
      get: () => g.snap,
      set: v => g.snap = v,
    },
  })
  const form = controls({
    colour: {
      type: 'color',
      get: () => [mat() & 255, (mat() >> 8) & 255, (mat() >> 16) & 255].map(v => v / 255) as [number, number, number],
      set: ([r, g, b]) => setMat((mat() & 0xFF000000) | [r, g, b].reduce((a, v, i) => a | (Math.round(Math.min(1, v) * 255) << (i * 8)), 0)),
    },
    surface: {
      type: 'number',
      min: 0,
      max: 15,
      step: 1,
      get: () => (mat() >>> 24) & 15,
      set: v => setMat((mat() & ~(15 << 24)) | (Math.round(v) << 24)),
    },
    position: {
      type: 'vector',
      step: 0.01,
      pad: [0, 2],
      get: () => live()
        ? t().pos
        : [0, 0, 0],
      set: v => edit(x => x.pos = v as typeof x.pos),
    },
    rotation: {
      type: 'vector',
      step: 0.5,
      pad: [1, 0],
      labels: ['rx', 'ry', 'rz'],
      get: () => live()
        ? quatToEuler(t().rot)
        : [0, 0, 0],
      set: v => edit(x => x.rot = eulerToQuat(v as [number, number, number])),
    },
    scale: {
      type: 'number',
      min: 0.01,
      max: 10,
      step: 0.01,
      get: () => live()
        ? t().scale
        : 1,
      set: v => edit(x => x.scale = v),
    },
  })
  const actions = h('div', 'btns', button('focus  F', () => api.focus()), button('parent', () => {
    const p = live()
      ? scene.get(sel())!.parent
      : undefined
    if (p !== undefined)
      api.select(p)
  }), button('duplicate', () => {
    if (!live())
      return
    const { transform, parent, mesh, material, flags } = scene.get(sel())!
    api.select(scene.spawn({
      transform,
      mesh,
      material,
      flags,
      ...(parent !== undefined && { parent }),
    }))
  }), button('delete', () => {
    if (live()) {
      scene.despawn(sel())
      api.select()
    }
  }, 'danger'), button('clear  Esc', () => api.select()), button('undo', () => scene.undo()), button('redo', () => scene.redo()))
  const empty = h('p', 'dim', 'click an entity in the viewport, the scene graph or the radar. W E R: gizmo mode, X: space, F: focus.')
  const form$ = h('div', '', head, form.el, h('h4', '', 'world matrix'), matrix)
  let shown = ''
  return {
    body: Object.assign(h('div', '', tools.el, empty, form$, actions), {
      onpointerdown: () => held = true,
    }),
    slow() {
      tools.refresh()
      const s = sel()
      empty.hidden = live()
      form$.hidden = !live()
      if (!live())
        return
      const inst = scene.get(s)!
      const key = `${s}:${inst.material}`
      if (key !== shown) {
        shown = key
        const sw = h('i', 'sw big')
        sw.style.background = swatchOf(inst.material)
        const name = Object.entries(world.meshes.names).find(([, v]) => v === inst.mesh)?.[0] ?? `mesh ${inst.mesh}`
        head.replaceChildren(sw, h('div', '', h('b', '', name), h('div', 'dim', `${tag(s)} · material ${inst.material >>> 24 & 15} ${swatchOf(inst.material)} · flags ${inst.flags}${inst.parent !== undefined
          ? ` · parent ${tag(inst.parent)}`
          : ''}`)))
      }
      form.refresh()
      const w = inst.world
      matrix.textContent = [0, 1, 2].map(r => w.slice(r * 4, r * 4 + 4).map(v => v.toFixed(3).padStart(8)).join(' ')).join('\n')
    },
  }
}
