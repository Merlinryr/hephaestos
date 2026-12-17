import { drag, h } from '../../utils/dom'

export interface NumberOpts { min?: number | undefined, max?: number | undefined, step?: number | undefined, label?: string | undefined, cls?: string }

const clamp = (v: number, { min = -Infinity, max = Infinity }: NumberOpts): number => Math.min(max, Math.max(min, v))
const digits = (step: number): number => Math.max(0, Math.min(4, -Math.floor(Math.log10(step))))

/** A number field; drag its label (or the field with Alt) to scrub by `step` per pixel, Shift ×10. */
export function numberField(opts: NumberOpts, input: (v: number) => void): { el: HTMLElement, set: (v: number) => void, busy: () => boolean } {
  const step = opts.step ?? 0.01
  const field = h('input', 'num')
  field.inputMode = 'decimal'
  const tag = h('i', `scrub ${opts.cls ?? ''}`, opts.label ?? '↔')
  const el = h('span', 'numf', tag, field)
  let value = 0
  let scrubbing = false
  const show = (v: number): void => {
    field.value = v.toFixed(digits(step))
  }
  const commit = (v: number): void => {
    value = clamp(v, opts)
    show(value)
    input(value)
  }
  drag(tag, (dx, _, e) => commit(value + dx * step * (e.shiftKey ? 10 : 1)), () => {
    scrubbing = true
  }, () => scrubbing = false)
  field.addEventListener('change', () => {
    const v = Number(field.value)
    Number.isFinite(v)
      ? commit(v)
      : show(value)
  })
  field.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      commit(value + (e.key === 'ArrowUp'
        ? 1
        : -1) * step * (e.shiftKey ? 10 : 1))
    }
    e.stopPropagation()
  })
  return {
    el,
    set(v) {
      value = v
      if (document.activeElement !== field)
        show(v)
    },
    busy: () => scrubbing || document.activeElement === field,
  }
}
