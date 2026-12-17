import type { Pixels } from '@heph/engine/debug'
import type { HudCtx, Panel } from './hud'
import { toPng, toValues } from '@heph/engine/debug'
import { h } from '../../utils/dom'
import { bytes } from '../../utils/format'
import { controls } from '../molecules/controls'

interface Shot { px: Pixels, values: number[] | undefined, n: number }

function srgb(v: number): number {
  return v <= 0.0031308
    ? v * 12.92
    : 1.055 * v ** (1 / 2.4) - 0.055
}

/**
 * Any graph texture on demand (one paused frame with a capture pass): channel isolation, value range, gamma,
 * mip and layer, zoom and pan, a per-texel probe, live refresh, PNG export and a thumbnail sheet of every target.
 */
export function targetsPanel({ engine, debug }: HudCtx): Panel {
  const s = {
    name: '',
    mip: 0,
    layer: 0,
    channel: 'rgb',
    auto: true,
    range: [0, 1] as [number, number],
    gamma: true,
    live: false,
  }
  const list = h('div', 'chips')
  const view = h('canvas', 'tex')
  const probe = h('p', 'probe dim', 'hover the image to probe texels')
  const meta = h('p', 'dim')
  const sheet = h('div', 'sheet')
  const image = document.createElement('canvas')
  let shot: Shot | undefined
  let zoom = 1
  let pan: [number, number] = [0, 0]
  let busy = false
  let pending = false
  let lastLive = 0

  const textures = (): [string, { format?: string, size?: readonly number[], bytes?: number | undefined, lifetime: string }][] =>
    Object.entries(engine.graph.dump().resources).filter(([, r]) => r.format)

  const paint = (): void => {
    if (!shot)
      return
    const { px, values, n } = shot
    if (values) {
      const out = new ImageData(px.width, px.height)
      // Channels the texture lacks fall back to its first (r32float depth shown for any channel).
      const want = s.channel === 'rgb'
        ? [0, 1, 2]
        : [{ r: 0, g: 1, b: 2, a: 3 }[s.channel as 'r']]
      const pick = want.some(c => c < n)
        ? want.filter(c => c < n)
        : [0]
      let [lo, hi] = s.range
      if (s.auto) {
        ;[lo, hi] = [Infinity, -Infinity]
        for (let i = 0; i < values.length; i++) {
          const v = values[i]!
          if (pick.includes(i % n) && Number.isFinite(v)) {
            lo = Math.min(lo, v)
            hi = Math.max(hi, v)
          }
        }
        s.range = [lo, hi]
      }
      const k = 1 / Math.max(1e-9, hi - lo)
      const tone = (v: number): number => {
        const t = Math.min(1, Math.max(0, (v - lo) * k))
        return Math.round((s.gamma
          ? srgb(t)
          : t) * 255)
      }
      for (let t = 0; t < px.width * px.height; t++) {
        const o = t * 4
        if (s.channel === 'rgb' && n >= 3) {
          for (let c = 0; c < 3; c++) out.data[o + c] = tone(values[t * n + c]!)
        }
        else if (s.channel === 'rgb' && n === 2) {
          out.data.set([
            tone(values[t * n]!),
            tone(values[t * n + 1]!),
            0,
          ], o)
        }
        else {
          out.data.fill(tone(values[t * n + pick[0]!]!), o, o + 3)
        }
        out.data[o + 3] = 255
      }
      Object.assign(image, { width: px.width, height: px.height })
      image.getContext('2d')!.putImageData(out, 0, 0)
    }
    draw()
  }
  function draw(): void {
    const r = devicePixelRatio
    Object.assign(view, { width: view.clientWidth * r, height: view.clientHeight * r })
    const g = view.getContext('2d')!
    g.imageSmoothingEnabled = zoom < 2
    const fit = Math.min(view.width / image.width, view.height / image.height) * zoom
    g.setTransform(fit, 0, 0, fit, view.width / 2 + pan[0] * r - (image.width * fit) / 2, view.height / 2 + pan[1] * r - (image.height * fit) / 2)
    g.drawImage(image, 0, 0)
  }
  const capture = async (): Promise<void> => {
    if (busy)
      pending = true
    if (!debug || !s.name || busy)
      return
    busy = true
    try {
      const px = await debug.grab(s.name, s.mip, s.layer)
      let values: number[] | undefined
      try {
        values = toValues(px)
      }
      catch {
        const img = new Image()
        img.src = await toPng(px)
        await img.decode()
        Object.assign(image, { width: px.width, height: px.height })
        image.getContext('2d')!.drawImage(img, 0, 0)
      }
      shot = {
        px,
        values,
        n: values
          ? values.length / (px.width * px.height)
          : 3,
      }
      paint()
      const r = engine.graph.dump().resources[s.name]
      meta.textContent = `${s.name} · ${px.format} · ${px.width}×${px.height} · mip ${s.mip} · layer ${s.layer} · ${bytes(r?.bytes ?? 0)} · ${r?.lifetime}${values
        ? ` · range ${s.range.map(v => v.toPrecision(4)).join(' … ')}`
        : ''}`
    }
    catch (e) {
      meta.textContent = `${s.name}: ${(e as Error).message}`
    }
    finally {
      busy = false
      // A request that came in mid-capture (a mip scrub) gets the latest settings.
      if (pending) {
        pending = false
        void capture()
      }
    }
  }
  const select = (name: string): void => {
    s.name = name
    Object.assign(s, { mip: 0, layer: 0 })
    zoom = 1
    pan = [0, 0]
    ;[...list.children].forEach(c => c.classList.toggle('on', c.textContent === name))
    void capture()
  }
  const thumbs = async (): Promise<void> => {
    sheet.replaceChildren()
    for (const [name, r] of textures()) {
      try {
        const img = h('img')
        img.src = await toPng(await debug!.grab(name))
        const fig = h('figure', 'thumb', img, h('figcaption', '', name, h('span', 'dim', ` ${r.format}`)))
        fig.addEventListener('click', () => select(name))
        sheet.append(fig)
      }
      catch {}
    }
  }

  const ctl = controls({
    'channel': {
      type: 'select',
      options: ['rgb', 'r', 'g', 'b', 'a'],
      buttons: true,
      get: () => s.channel,
      set: (v) => {
        s.channel = v
        paint()
      },
    },
    'auto range': {
      type: 'bool',
      get: () => s.auto,
      set: (v) => {
        s.auto = v
        paint()
      },
    },
    'range': {
      type: 'interval',
      min: -1,
      max: 2,
      step: 0.001,
      get: () => s.range,
      set: (v) => {
        s.range = v
        s.auto = false
        paint()
      },
    },
    'srgb': {
      type: 'bool',
      get: () => s.gamma,
      set: (v) => {
        s.gamma = v
        paint()
      },
    },
    'mip / layer': {
      type: 'vector',
      step: 1,
      labels: ['m', 'l'],
      get: () => [s.mip, s.layer],
      set: ([m, l]) => {
        Object.assign(s, {
          mip: Math.max(0, Math.round(m!)),
          layer: Math.max(0, Math.round(l!)),
        })
        void capture()
      },
    },
    'live 1 Hz': {
      type: 'bool',
      get: () => s.live,
      set: v => s.live = v,
    },
    'actions': {
      type: 'buttons',
      items: {
        capture: () => void capture(),
        fit: () => {
          zoom = 1
          pan = [0, 0]
          draw()
        },
        png: () => image.toBlob(b => b && Object.assign(h('a'), {
          href: URL.createObjectURL(b),
          download: `${s.name}.png`,
        }).click()),
        sheet: () => void thumbs(),
      },
    },
  })

  view.addEventListener('wheel', (e) => {
    e.preventDefault()
    zoom = Math.min(64, Math.max(0.25, zoom * (e.deltaY < 0
      ? 1.25
      : 0.8)))
    draw()
  }, { passive: false })
  view.addEventListener('pointermove', (e) => {
    if (e.buttons & 1) {
      pan = [pan[0] + e.movementX, pan[1] + e.movementY]
      draw()
    }
    if (!shot)
      return
    const r = devicePixelRatio
    const fit = Math.min(view.width / image.width, view.height / image.height) * zoom
    const x = Math.floor(((e.offsetX - view.clientWidth / 2 - pan[0]) * r + (image.width * fit) / 2) / fit)
    const y = Math.floor(((e.offsetY - view.clientHeight / 2 - pan[1]) * r + (image.height * fit) / 2) / fit)
    if (x < 0 || y < 0 || x >= image.width || y >= image.height)
      return
    const t = y * image.width + x
    const v = shot.values?.slice(t * shot.n, t * shot.n + shot.n).map(c => c.toPrecision(5)).join('  ') ?? 'decoded as PNG'
    probe.textContent = `[${x}, ${y}]  ${v}`
  })

  return {
    body: h('div', 'targets', list, h('div', 'tex-wrap', view), probe, meta, ctl.el, sheet),
    show: select,
    slow() {
      ctl.refresh()
      const names = textures().map(([n]) => n)
      if (list.childElementCount !== names.length) {
        list.replaceChildren(...names.map((n) => {
          const b = h('button', `chip${n === s.name
            ? ' on'
            : ''}`, n)
          b.addEventListener('click', () => select(n))
          return b
        }))
      }
      if (s.live && performance.now() - lastLive > 1000) {
        lastLive = performance.now()
        void capture()
      }
    },
  }
}
