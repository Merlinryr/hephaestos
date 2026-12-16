/** The view-mode select. */
export function viewPicker(views: string[], current: string, pick: (mode: string) => void): HTMLElement {
  const el = document.createElement('label')
  el.className = 'stat'
  const select = document.createElement('select')
  select.append(...views.map(v => new Option(v, v, false, v === current)))
  select.addEventListener('change', () => pick(select.value))
  el.append(Object.assign(document.createElement('span'), { textContent: 'view' }), select)
  return el
}
