/** A labelled select; `set` syncs it when the value changes elsewhere (keys, agent API). */
export function picker(label: string, options: string[], current: string, pick: (value: string) => void): { el: HTMLElement, set: (value: string) => void } {
  const el = document.createElement('label')
  el.className = 'stat'
  const select = document.createElement('select')
  select.append(...options.map(v => new Option(v, v, false, v === current)))
  select.addEventListener('change', () => pick(select.value))
  el.append(Object.assign(document.createElement('span'), { textContent: label }), select)
  return {
    el,
    set: v => select.value = v,
  }
}
