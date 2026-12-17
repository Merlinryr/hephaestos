/** An element with a class and children. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (cls)
    el.className = cls
  el.append(...children)
  return el
}

/** Pointer drag on `el` with capture: `move` gets the delta since the last event and the event. */
export function drag(el: HTMLElement, move: (dx: number, dy: number, e: PointerEvent) => void, start?: (e: PointerEvent) => boolean | void, end?: () => void): void {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || start?.(e) === false)
      return
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    let [x, y] = [e.clientX, e.clientY]
    const onMove = (m: PointerEvent): void => {
      move(m.clientX - x, m.clientY - y, m)
      ;[x, y] = [m.clientX, m.clientY]
    }
    const onUp = (): void => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      end?.()
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
  })
}

/** A 2D canvas sized to its CSS box at device pixel ratio; `fit()` resizes and returns the context in CSS pixels. */
export function canvas2d(cls: string, height: number): { el: HTMLCanvasElement, fit: () => { g: CanvasRenderingContext2D, w: number, h: number } } {
  const el = h('canvas', cls)
  el.style.height = `${height}px`
  const g = el.getContext('2d')!
  return {
    el,
    fit() {
      const r = devicePixelRatio
      const [w, hh] = [el.clientWidth, el.clientHeight]
      if (el.width !== Math.round(w * r) || el.height !== Math.round(hh * r)) {
        Object.assign(el, {
          width: Math.round(w * r),
          height: Math.round(hh * r),
        })
      }
      g.setTransform(r, 0, 0, r, 0, 0)
      g.clearRect(0, 0, w, hh)
      return { g, w, h: hh }
    },
  }
}

/** Theme colours from the HUD's CSS variables, for canvases. */
export const INK = {
  fg: '#ececec',
  dim: '#7c7c7c',
  faint: '#262626',
  yel: '#f3eda0',
  red: '#ff4b3e',
  grn: '#86d24a',
  blu: '#5fb4ff',
  pink: '#ff5fa2',
}

/** Phones, portrait or landscape: one window at a time as a bottom sheet. Mirrors the media query in hud.css. */
export const PHONE = '(max-width: 760px), (max-height: 500px)'
