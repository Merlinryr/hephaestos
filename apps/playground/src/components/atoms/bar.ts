/** A horizontal bar filled to `fraction` (clamped to 1); red when over budget. */
export function bar(): { el: HTMLElement, set: (fraction: number, over: boolean) => void } {
  const el = document.createElement('span')
  el.className = 'bar'
  const fill = el.appendChild(document.createElement('span'))
  return {
    el,
    set(fraction, over) {
      fill.style.width = `${Math.min(1, Math.max(0, fraction)) * 100}%`
      el.classList.toggle('over', over)
    },
  }
}
