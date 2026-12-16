import type { Stats } from '@heph/engine/debug'
import { stat } from '../atoms/stat'
import { passRow } from '../molecules/pass-row'
import { viewPicker } from '../molecules/view-picker'

interface OverlayApi {
  stats: () => Stats
  views: () => string[]
  view: string
  setView: (mode: string) => Promise<void>
  passes: () => string[]
  disabled: () => string[]
  toggle: (name: string) => boolean
}

const mib = (b: number): string => `${(b / 2 ** 20).toFixed(1)} MiB`

/** R10: frame stats, per-pass GPU bars against budget, pass toggles and the view picker. ` toggles it. */
export function debugOverlay(api: OverlayApi): void {
  const el = document.createElement('aside')
  el.className = 'overlay'
  el.hidden = true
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
  el.append(...head.map(s => s.el), viewPicker(api.views(), api.view, m => void api.setView(m)), list)
  document.body.append(el)

  const refresh = (): void => {
    if (el.hidden)
      return
    const s = api.stats()
    ;[
      `${s.fps}`,
      `${s.frameMs} / ${s.cpuMs.toFixed(2)} / ${s.gpuMs.toFixed(2)}`,
      `${s.renderScale}`,
      `${s.tier}`,
      `${s.draws} / ${s.dispatches}`,
      `${s.instances} / ${s.visible}`,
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
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Backquote') {
      el.hidden = !el.hidden
      refresh()
    }
  })
}
