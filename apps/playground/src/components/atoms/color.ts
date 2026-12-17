import type { Rgb } from '../../utils/color'
import { fromHex, hsvToRgb, rgbToHsv, toHex } from '../../utils/color'
import { canvas2d, drag, h } from '../../utils/dom'

/** Swatch + hex field; the swatch opens a saturation/value square, a hue strip and an intensity field for HDR tints. */
export function colorPicker(input: (c: Rgb) => void): { el: HTMLElement, set: (c: Rgb) => void, busy: () => boolean } {
  const swatch = h('button', 'swatch')
  swatch.type = 'button'
  const hex = h('input', 'num hex')
  const sv = canvas2d('cp-sv', 110)
  const hue = canvas2d('cp-hue', 12)
  const gain = h('input', 'num')
  const pop = h('div', 'cp', sv.el, hue.el, h('label', 'row', h('span', 'dim', 'intensity'), gain))
  pop.hidden = true
  let hsv: Rgb = [0, 0, 1]
  let k = 1
  let editing = false
  const color = (): Rgb => hsvToRgb(...hsv).map(v => v * k) as Rgb
  const paint = (): void => {
    const c = hsvToRgb(...hsv)
    swatch.style.background = toHex(c)
    if (document.activeElement !== hex)
      hex.value = toHex(c)
    if (document.activeElement !== gain)
      gain.value = k.toFixed(2)
    if (pop.hidden)
      return
    const { g, w, h: hh } = sv.fit()
    const x = g.createLinearGradient(0, 0, w, 0)
    x.addColorStop(0, '#fff')
    x.addColorStop(1, toHex(hsvToRgb(hsv[0], 1, 1)))
    g.fillStyle = x
    g.fillRect(0, 0, w, hh)
    const y = g.createLinearGradient(0, 0, 0, hh)
    y.addColorStop(0, '#0000')
    y.addColorStop(1, '#000')
    g.fillStyle = y
    g.fillRect(0, 0, w, hh)
    g.strokeStyle = hsv[2] > 0.5
      ? '#000'
      : '#fff'
    g.beginPath()
    g.arc(hsv[1] * w, (1 - hsv[2]) * hh, 5, 0, Math.PI * 2)
    g.stroke()
    const u = hue.fit()
    const r = u.g.createLinearGradient(0, 0, u.w, 0)
    for (let i = 0; i <= 6; i++) r.addColorStop(i / 6, toHex(hsvToRgb(i / 6, 1, 1)))
    u.g.fillStyle = r
    u.g.fillRect(0, 2, u.w, u.h - 4)
    u.g.fillStyle = '#fff'
    u.g.fillRect(hsv[0] * u.w - 1.5, 0, 3, u.h)
  }
  const emit = (): void => {
    paint()
    input(color())
  }
  const at = (el: HTMLElement, e: PointerEvent): [number, number] => {
    const r = el.getBoundingClientRect()
    return [
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    ]
  }
  const pickSv = (e: PointerEvent): void => {
    const [x, y] = at(sv.el, e)
    hsv = [hsv[0], x, 1 - y]
    emit()
  }
  const pickHue = (e: PointerEvent): void => {
    hsv = [at(hue.el, e)[0], hsv[1], hsv[2]]
    emit()
  }
  const busy = (v: boolean) => (): void => {
    editing = v
  }
  drag(sv.el, (_, __, e) => pickSv(e), (e) => {
    busy(true)()
    pickSv(e)
  }, busy(false))
  drag(hue.el, (_, __, e) => pickHue(e), (e) => {
    busy(true)()
    pickHue(e)
  }, busy(false))
  swatch.addEventListener('click', () => {
    pop.hidden = !pop.hidden
    paint()
  })
  hex.addEventListener('change', () => {
    const c = fromHex(hex.value)
    if (c) {
      hsv = rgbToHsv(c)
      emit()
    }
  })
  gain.addEventListener('change', () => {
    k = Math.max(0, Number(gain.value) || 0)
    emit()
  })
  for (const f of [hex, gain]) f.addEventListener('keydown', e => e.stopPropagation())
  return {
    el: h('span', 'color', swatch, hex, pop),
    set(c) {
      if (editing)
        return
      k = Math.max(1, ...c)
      hsv = rgbToHsv(c.map(v => v / k) as Rgb)
      paint()
    },
    busy: () => editing || !pop.hidden,
  }
}
