import type { HudCtx, Panel } from './hud'
import { logs } from '@heph/engine'
import { h } from '../../utils/dom'
import { button } from '../atoms/toggle'

const errors: string[] = []
const note = (m: string): number => errors.push(`${performance.now().toFixed(1)} ✕ ${m}`)
addEventListener('error', e => note(e.message))
addEventListener('unhandledrejection', e => note(String(e.reason)))

/** The engine log and uncaught errors, newest last, with a filter. */
export function consolePanel(_: HudCtx): Panel {
  const filter = h('input', 'num str')
  filter.placeholder = 'filter'
  filter.addEventListener('keydown', e => e.stopPropagation())
  const out = h('pre', 'log')
  let cleared = 0
  let seen = ''
  return {
    body: h('div', 'console', h('div', 'row-label', filter, button('clear', () => cleared = performance.now())), out),
    slow() {
      const q = filter.value.toLowerCase()
      const lines = [
        ...logs(),
        ...errors,
      ].filter(l => Number.parseFloat(l) > cleared && l.toLowerCase().includes(q)).sort((a, b) => Number.parseFloat(a) - Number.parseFloat(b))
      const text = lines.join('\n') || '— empty —'
      if (text === seen)
        return
      seen = text
      out.replaceChildren(...lines.map(l => h('div', l.includes('✕') || /error|lost/.test(l)
        ? 'err'
        : '', l)))
      out.scrollTop = out.scrollHeight
    },
  }
}
