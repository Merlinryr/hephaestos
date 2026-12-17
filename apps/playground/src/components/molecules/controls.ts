import type { Rgb } from '../../utils/color'
import { h, INK } from '../../utils/dom'
import { colorPicker } from '../atoms/color'
import { graph } from '../atoms/graph'
import { numberField } from '../atoms/number'
import { pad } from '../atoms/pad'
import { slider } from '../atoms/slider'
import { button, segmented, toggle } from '../atoms/toggle'
import { picker } from './picker'

interface Ref<T> { get: () => T, set?: (v: T) => void }
export type Control
  = | { type: 'number', min?: number, max?: number, step?: number } & Ref<number>
    | { type: 'bool' } & Ref<boolean>
    | { type: 'select', options: string[], buttons?: boolean } & Ref<string>
    | { type: 'color' } & Ref<Rgb>
    | { type: 'vector', step?: number, labels?: string[], pad?: [number, number] } & Ref<number[]>
    | { type: 'interval', min: number, max: number, step?: number } & Ref<[number, number]>
    | { type: 'text' } & Ref<string>
    | { type: 'monitor', unit?: string, color?: string } & Ref<number>
    | { type: 'buttons', items: Record<string, () => void> }
    | { type: 'folder', items: Schema, open?: boolean }
export type Schema = Record<string, Control>

/** A get/set pair on an object field, with the value shown while the field is unset. */
export function bind<T extends object, K extends keyof T>(obj: T, key: K, fallback: NonNullable<T[K]>): Ref<NonNullable<T[K]>> {
  return {
    get: () => obj[key] ?? fallback,
    set: v => obj[key] = v,
  }
}

const AXIS = [INK.red, INK.grn, INK.blu, INK.yel]

interface Built { el: HTMLElement, refresh: () => void }

function build(c: Control): Built {
  const ro = 'set' in c && !c.set
  switch (c.type) {
    case 'number': {
      const w = c.min !== undefined && c.max !== undefined
        ? slider(c.min, c.max, c.step ?? (c.max - c.min) / 100, v => c.set?.(v))
        : numberField({ step: c.step, min: c.min, max: c.max }, v => c.set?.(v))
      return {
        el: w.el,
        refresh: () => w.busy() || w.set(c.get()),
      }
    }
    case 'bool': {
      const t = toggle(v => c.set?.(v))
      t.el.disabled = ro
      return {
        el: t.el,
        refresh: () => t.set(c.get()),
      }
    }
    case 'select': {
      const s = c.buttons
        ? segmented(c.options, v => c.set?.(v))
        : picker('', c.options, c.get(), v => c.set?.(v))
      return {
        el: s.el,
        refresh: () => s.set(c.get()),
      }
    }
    case 'color': {
      const p = colorPicker(v => c.set?.(v))
      return {
        el: p.el,
        refresh: () => p.busy() || p.set(c.get()),
      }
    }
    case 'vector': {
      const v0 = c.get()
      const labels = c.labels ?? ['x', 'y', 'z', 'w']
      const fields = v0.map((_, i) => numberField({ step: c.step ?? 0.01, label: labels[i], cls: `ax${i}` }, (v) => {
        const next = [
          ...c.get(),
        ]
        next[i] = v
        c.set?.(next)
      }))
      fields.forEach((f, i) => f.el.style.setProperty('--ax', AXIS[i]!))
      const [a, b] = c.pad ?? [0, 1]
      const p = c.pad && pad([labels[a]!, labels[b]!], c.step ?? 0.01, (dx, dy) => {
        const next = [
          ...c.get(),
        ]
        next[a]! += dx
        // A ground-plane pad (z) grows towards the viewer as you drag down; a y pad grows up.
        next[b]! += b === 2
          ? -dy
          : dy
        c.set?.(next)
      })
      return {
        el: h('div', 'vec', h('div', 'vec-f', ...fields.map(f => f.el)), ...(p
          ? [p.el]
          : [])),
        refresh() {
          const v = c.get()
          fields.forEach((f, i) => f.busy() || f.set(v[i]!))
          p?.draw([v[a]!, v[b]!])
        },
      }
    }
    case 'interval': {
      const step = c.step ?? (c.max - c.min) / 100
      const range = h('span', 'range-fill')
      // Typed ends may leave the track's domain (an HDR range); the fill shows the part inside it.
      const ends = [0, 1].map(i => numberField({ step }, (v) => {
        const next = [
          ...c.get(),
        ] as [number, number]
        next[i] = v
        c.set?.(next.sort((x, y) => x - y))
      }))
      return {
        el: h('div', 'interval', ends[0]!.el, h('span', 'track', range), ends[1]!.el),
        refresh() {
          const [lo, hi] = c.get()
          ends[0]!.set(lo)
          ends[1]!.set(hi)
          const at = (v: number): number => Math.min(100, Math.max(0, ((v - c.min) / (c.max - c.min)) * 100))
          range.style.left = `${at(lo)}%`
          range.style.width = `${at(hi) - at(lo)}%`
        },
      }
    }
    case 'text': {
      const f = h('input', 'num str')
      f.readOnly = true
      return {
        el: f,
        refresh: () => document.activeElement === f || (f.value = c.get()),
      }
    }
    case 'monitor': {
      const values: number[] = []
      const g = graph([
        { label: '', color: c.color ?? INK.yel, values },
      ], { height: 36, unit: c.unit, fill: true })
      return {
        el: g.el,
        refresh() {
          values.push(c.get())
          if (values.length > 240)
            values.shift()
          g.draw()
        },
      }
    }
    case 'buttons':
      return {
        el: h('span', 'btns', ...Object.entries(c.items).map(([k, run]) => button(k, run))),
        refresh() {},
      }
    case 'folder':
      return folder(c.items)
  }
}

// The <details> around a nested folder shows and hides it.
function folder(schema: Schema): Built {
  const rows = Object.entries(schema).map(([label, c]) => {
    const b = build(c)
    if (c.type === 'folder') {
      const d = h('details', 'fold', h('summary', '', label), b.el)
      d.open = c.open ?? true
      return {
        el: d,
        refresh: () => d.open && b.refresh(),
      }
    }
    const wide = c.type === 'monitor'
    return {
      el: h('div', `ctl${wide ? ' wide' : ''}`, h('span', 'dim', label), b.el),
      refresh: b.refresh,
    }
  })
  const el = h('div', 'ctls', ...rows.map(r => r.el))
  return {
    el,
    refresh: () => rows.forEach(r => r.refresh()),
  }
}

/** Leva-like panel from a schema: sliders, toggles, selects, colours, vectors with a joystick, intervals, monitors, buttons and nested folders. */
export function controls(schema: Schema): Built {
  const f = folder(schema)
  f.refresh()
  return f
}
