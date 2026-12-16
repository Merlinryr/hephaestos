/** A labelled value. */
export function stat(label: string): { el: HTMLElement, set: (value: string) => void } {
  const el = document.createElement('div')
  el.className = 'stat'
  el.append(Object.assign(document.createElement('span'), { textContent: label }))
  const value = el.appendChild(document.createElement('b'))
  return {
    el,
    set: v => value.textContent = v,
  }
}
