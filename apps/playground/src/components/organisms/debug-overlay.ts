import type { Lighting } from '@heph/engine'
import type { GizmoMode, GizmoSpace, Stats } from '@heph/engine/debug'
import { stat } from '../atoms/stat'
import { passRow } from '../molecules/pass-row'
import { picker } from '../molecules/picker'

interface OverlayApi {
  stats: () => Stats
  views: () => string[]
  view: string
  setView: (mode: string) => Promise<void>
  passes: () => string[]
  disabled: () => string[]
  toggle: (name: string) => boolean
  gizmo: { mode: GizmoMode, space: GizmoSpace, snap: boolean }
}

const mib = (b: number): string => `${(b / 2 ** 20).toFixed(1)} MiB`

/** R10: frame stats, per-pass GPU bars against budget, pass toggles and the view picker. ` or the stats button toggles them. Gizmo pickers stay visible for touch. */
export function debugOverlay(api: OverlayApi, lighting?: Lighting): void {
  const el = document.createElement('aside')
  el.className = 'overlay'
  const body = document.createElement('div')
  body.hidden = true
  const g = api.gizmo
  const tools = [
    picker('gizmo', ['translate', 'rotate', 'scale'], g.mode, v => g.mode = v as GizmoMode),
    picker('space', ['world', 'local'], g.space, v => g.space = v as GizmoSpace),
    picker('snap', ['off', 'on'], 'off', v => g.snap = v === 'on'),
  ]
  const toggle = Object.assign(document.createElement('button'), { textContent: 'stats' })
  const bar = document.createElement('div')
  bar.className = 'tools'
  bar.append(toggle, ...tools.map(t => t.el))
  if (lighting) {
    for (const key of ['hour', 'normalBias', 'slopeBias'] as const) {
      const label = document.createElement('label')
      label.textContent = `${key} `
      const input = document.createElement('input')
      const fallback = { hour: 15, normalBias: 0.45, slopeBias: 0.75 }
      Object.assign(input, {
        type: 'range',
        min: 0,
        max: key === 'hour'
          ? 24
          : 3,
        step: 0.01,
        value: lighting[key] ?? fallback[key],
      })
      const value = document.createElement('output')
      value.value = input.value
      input.oninput = () => {
        lighting[key] = input.valueAsNumber
        value.value = input.value
      }
      label.append(input, value)
      body.append(label, document.createElement('br'))
    }
  }
  const head = [
    'fps',
    'frame / cpu / gpu ms',
    'render scale',
    'tier',
    'draws / dispatches',
    'instances / visible',
    'vram (est.)',
    'debug overlay ms',
  ].map(stat)
  const rows = new Map<string, ReturnType<typeof passRow>>()
  const list = document.createElement('div')
  body.append(...head.map(s => s.el), picker('view', api.views(), api.view, m => void api.setView(m)).el, list)
  el.append(bar, body)
  document.body.append(el)

  const refresh = (): void => {
    ;[
      g.mode,
      g.space,
      g.snap ? 'on' : 'off',
    ].forEach((v, i) => tools[i]!.set(v))
    if (body.hidden)
      return
    const s = api.stats()
    ;[
      `${s.fps}`,
      `${s.frameMs} / ${s.cpuMs.toFixed(2)} / ${s.gpuMs.toFixed(2)}`,
      `${s.renderScale}`,
      `${s.tier}`,
      `${s.cpuDrawCalls} / ${s.dispatches}`,
      `${s.instances} / ${s.visible} (−${s.frustumCulled} frustum, −${s.occlusionCulled} occluded)`,
      mib(s.vramBytes),
      `${s.overlayMs} (≤ ${s.overlayBudgetMs})`,
    ].forEach((v, i) => head[i]!.set(v))
    head[7]!.el.classList.toggle('over', s.overlayMs > s.overlayBudgetMs)
    const off = api.disabled()
    for (const name of api.passes()) {
      if (!rows.has(name)) {
        rows.set(name, passRow(name, () => api.toggle(name)))
        list.append(rows.get(name)!.el)
      }
      const t = s.passes.find(p => p.name === name)
      // Overlay passes share their budget; the others show their share of the frame.
      rows.get(name)!.set(t?.gpuMs ?? 0, t?.overlay ? s.overlayBudgetMs : s.budgetMs, !!t?.overlay && t.gpuMs > s.overlayBudgetMs, !off.includes(name))
    }
  }
  setInterval(refresh, 250)
  const show = (): void => {
    body.hidden = !body.hidden
    refresh()
  }
  toggle.addEventListener('click', show)
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Backquote')
      show()
  })
}
