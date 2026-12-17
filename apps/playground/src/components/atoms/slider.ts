import { drag, h } from '../../utils/dom'
import { numberField } from './number'

/** A ticked track with a square knob plus a scrubbable field, Leva style. */
export function slider(min: number, max: number, step: number, input: (v: number) => void): { el: HTMLElement, set: (v: number) => void, busy: () => boolean } {
  const fill = h('span', 'fill')
  const knob = h('span', 'knob')
  const track = h('span', 'track', fill, knob)
  let dragging = false
  const num = numberField({ min, max, step }, v => set(v, true))
  const place = (v: number): void => {
    const t = `${((v - min) / (max - min)) * 100}%`
    fill.style.width = t
    knob.style.left = t
  }
  function set(v: number, emit = false): void {
    place(v)
    num.set(v)
    if (emit)
      input(v)
  }
  const at = (e: PointerEvent): void => {
    const r = track.getBoundingClientRect()
    const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    set(Math.round((min + t * (max - min)) / step) * step, true)
  }
  drag(track, (_, __, e) => at(e), (e) => {
    dragging = true
    at(e)
  }, () => dragging = false)
  return {
    el: h('span', 'slider', track, num.el),
    set: v => set(v),
    busy: () => dragging || num.busy(),
  }
}
