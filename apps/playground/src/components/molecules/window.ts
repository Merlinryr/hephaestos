import { drag, h, PHONE } from '../../utils/dom'

export interface Rect { x: number, y: number, w: number, h: number }
type Saved = Partial<Rect> & { min?: boolean }

const KEY = 'heph.hud.win.'
let top = 10
/** Brings a window above the others. */
export const raise = (el: HTMLElement): string => el.style.zIndex = `${++top}`

/** A framed HUD window: white title strip with _ □ ×, a big caption, an inner bracketed frame. Drag, resize, collapse and maximise persist. */
export function hudWindow(id: string, title: string, caption: string, rect: Rect, close: () => void): { el: HTMLElement, body: HTMLElement, placed: () => boolean, move: (x: number, y: number, w?: number, h?: number) => void } {
  const saved: Saved = JSON.parse(localStorage.getItem(KEY + id) ?? '{}')
  const r = {
    ...rect,
    ...saved,
  }
  const el = h('section', 'win')
  const store = (): void => localStorage.setItem(KEY + id, JSON.stringify({
    x: el.offsetLeft,
    y: el.offsetTop,
    w: el.offsetWidth,
    h: el.classList.contains('min')
      ? r.h
      : el.offsetHeight,
    min: el.classList.contains('min'),
  }))
  const action = (glyph: string, label: string, run: () => void): HTMLButtonElement => {
    const b = h('button', '', glyph)
    Object.assign(b, { type: 'button', title: label, ariaLabel: label })
    b.addEventListener('pointerdown', e => e.stopPropagation())
    b.addEventListener('click', run)
    return b
  }
  const bar = h('header', 'win-bar', h('b', '', title), action('_', 'Collapse', () => {
    el.classList.toggle('min')
    store()
  }), action('□', 'Maximise', () => el.classList.toggle('max')), action('×', 'Close', close))
  const body = h('div', 'win-body')
  const frame = h('div', 'win-frame', ...['tl', 'tr', 'bl', 'br'].map(c => h('i', `sq ${c}`)), body)
  const label = h('div', 'win-label', h('span', '', caption.split(' / ')[0]!), h('span', 'dim', caption.split(' / ')[1] ?? ''))
  const grip = h('i', 'grip')
  el.append(label, bar, frame, grip)
  el.ariaLabel = title
  Object.assign(el.style, {
    left: `${r.x}px`,
    top: `${r.y}px`,
    width: `${r.w}px`,
    height: `${r.h}px`,
  })
  el.classList.toggle('min', !!saved.min)
  el.addEventListener('pointerdown', () => raise(el))
  drag(bar, (dx, dy) => {
    el.style.left = `${Math.max(0, Math.min(innerWidth - 60, el.offsetLeft + dx))}px`
    el.style.top = `${Math.max(document.querySelector<HTMLElement>('.hud .dock')?.offsetHeight ?? 28, Math.min(innerHeight - 20, el.offsetTop + dy))}px`
  }, () => !el.classList.contains('max') && !matchMedia(PHONE).matches, store)
  drag(grip, (dx, dy) => {
    el.style.width = `${Math.max(230, el.offsetWidth + dx)}px`
    el.style.height = `${Math.max(80, el.offsetHeight + dy)}px`
  }, undefined, store)
  bar.addEventListener('dblclick', () => el.classList.toggle('max'))
  return {
    el,
    body,
    placed: () => localStorage.getItem(KEY + id) !== null,
    move(x, y, w = el.offsetWidth, hh = el.offsetHeight) {
      Object.assign(el.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${w}px`,
        height: `${hh}px`,
      })
      store()
    },
  }
}
