import { h } from '../../utils/dom'

/** A square check, filled when on. */
export function toggle(change: (on: boolean) => void, label = ''): { el: HTMLButtonElement, set: (on: boolean) => void } {
  const el = h('button', 'tog', h('i'), label)
  el.type = 'button'
  el.addEventListener('click', () => {
    const on = !el.classList.contains('on')
    el.classList.toggle('on', on)
    el.ariaPressed = `${on}`
    change(on)
  })
  return {
    el,
    set: (on) => {
      el.classList.toggle('on', on)
      el.ariaPressed = `${on}`
    },
  }
}

/** One of a few options as joined buttons. */
export function segmented(options: string[], pick: (v: string) => void): { el: HTMLElement, set: (v: string) => void } {
  const buttons = options.map((o) => {
    const b = h('button', 'btn', o)
    b.type = 'button'
    b.addEventListener('click', () => {
      set(o)
      pick(o)
    })
    return b
  })
  function set(v: string): void {
    buttons.forEach(b => b.classList.toggle('on', b.textContent === v))
  }
  return {
    el: h('span', 'seg', ...buttons),
    set,
  }
}

export function button(label: string, run: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', `btn ${cls}`, label)
  b.type = 'button'
  b.addEventListener('click', run)
  return b
}
