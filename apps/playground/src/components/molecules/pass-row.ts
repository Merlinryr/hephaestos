import { bar } from '../atoms/bar'

/** One pass: an on/off toggle, its GPU ms and a bar against its budget. */
export function passRow(name: string, toggle: () => void) {
  const el = document.createElement('label')
  el.className = 'pass'
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true })
  box.addEventListener('change', toggle)
  const ms = document.createElement('span')
  const b = bar()
  el.append(box, Object.assign(document.createElement('span'), { textContent: name }), ms, b.el)
  return {
    el,
    set(gpuMs: number, budgetMs: number, over: boolean, on: boolean) {
      ms.textContent = gpuMs.toFixed(3)
      b.set(gpuMs / budgetMs, over)
      box.checked = on
    },
  }
}
