import type { Surface } from '@heph/engine'
import type { Schema } from '../molecules/controls'
import type { HudCtx, Panel } from './hud'
import { DAY, TIERS } from '@heph/engine'
import { h } from '../../utils/dom'
import { bind, controls } from '../molecules/controls'

type Rgb = [number, number, number]

/** Reloads with one URL parameter changed: for options the frame reads only at boot. */
function reloadWith(key: string, value: string): void {
  const url = new URL(location.href)
  url.searchParams.set(key, value)
  location.href = url.href
}

/** View modes as tiles, overlays, live lighting, day timeline and the 16 surface materials; boot-time options reload. */
export function renderPanel({ engine, debug, lighting }: HudCtx): Panel {
  const params = new URLSearchParams(location.search)
  const tiles = h('div', 'tiles')
  let overlays = { wireframe: false, bounds: false }
  const schema: Schema = {}
  if (debug) {
    schema.overlays = {
      type: 'folder',
      items: {
        'wireframe': {
          type: 'bool',
          get: () => overlays.wireframe,
          set: v => void debug.wireframe(v).then(on => overlays = { ...overlays, wireframe: on }),
        },
        'culled bounds': {
          type: 'bool',
          get: () => overlays.bounds,
          set: v => void debug.bounds(v).then(on => overlays = { ...overlays, bounds: on }),
        },
      },
    }
  }
  if (lighting) {
    const timeline = (): typeof DAY => lighting.timeline ??= structuredClone(DAY)
    const mat = (i: number): Surface => (lighting.materials ??= [])[i] ??= {}
    schema.lighting = {
      type: 'folder',
      items: {
        'hour': {
          type: 'number',
          min: 0,
          max: 24,
          step: 0.05,
          ...bind(lighting, 'hour', 15),
        },
        'normal bias': {
          type: 'number',
          min: 0,
          max: 3,
          step: 0.01,
          ...bind(lighting, 'normalBias', 0.45),
        },
        'slope bias': {
          type: 'number',
          min: 0,
          max: 3,
          step: 0.01,
          ...bind(lighting, 'slopeBias', 0.75),
        },
        'taa blend': {
          type: 'bool',
          get: () => lighting.taa !== false,
          set: v => lighting.taa = v,
        },
      },
    }
    schema.timeline = {
      type: 'folder',
      open: false,
      items: Object.fromEntries(DAY.map((k, i) => [
        `${k.hour}h`,
        {
          type: 'folder',
          open: false,
          items: {
            sun: {
              type: 'color',
              get: () => timeline()[i]!.sun,
              set: v => timeline()[i]!.sun = v,
            },
            sky: {
              type: 'color',
              get: () => timeline()[i]!.sky,
              set: v => timeline()[i]!.sky = v,
            },
            power: {
              type: 'number',
              min: 0,
              max: 8,
              step: 0.05,
              get: () => timeline()[i]!.power,
              set: v => timeline()[i]!.power = v,
            },
          },
        },
      ])) as Schema,
    }
    schema.materials = {
      type: 'folder',
      open: false,
      items: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [
        `#${i}${i >= 8
          ? ' metal'
          : ''}${i === 15
          ? ' emissive'
          : ''}`,
        {
          type: 'folder',
          open: false,
          items: {
            tint: {
              type: 'color',
              get: () => (lighting.materials?.[i]?.tint ?? [1, 1, 1]) as Rgb,
              set: v => mat(i).tint = v,
            },
            roughness: {
              type: 'number',
              min: 0,
              max: 1,
              step: 0.01,
              get: () => lighting.materials?.[i]?.roughness ?? 0,
              set: v => mat(i).roughness = v,
            },
            metalness: {
              type: 'number',
              min: 0,
              max: 1,
              step: 0.01,
              get: () => lighting.materials?.[i]?.metalness ?? (i >= 8
                ? 0.65
                : 0),
              set: v => mat(i).metalness = v,
            },
            emission: {
              type: 'number',
              min: 0,
              max: 10,
              step: 0.05,
              get: () => lighting.materials?.[i]?.emission ?? (i === 15
                ? 2
                : 0),
              set: v => mat(i).emission = v,
            },
            grain: {
              type: 'number',
              min: 0,
              max: 1,
              step: 0.01,
              get: () => lighting.materials?.[i]?.grain ?? 0,
              set: v => mat(i).grain = v,
            },
          },
        },
      ])) as Schema,
    }
    const boot = (param: string, on: boolean): Schema[string] => ({
      type: 'bool',
      get: () => on,
      set: v => reloadWith(param, v ? '1' : '0'),
    })
    schema['boot ↻'] = {
      type: 'folder',
      open: false,
      items: {
        'shadows': boot('shadow', lighting.shadows !== false),
        'ambient occlusion': boot('ao', !!lighting.ao),
        'GI': {
          type: 'select',
          options: ['sky', 'screen', 'probes', 'rc'],
          get: () => lighting.worldGI ?? (lighting.gi ? 'screen' : 'sky'),
          set: v => reloadWith('gi', v === 'sky'
            ? '0'
            : v === 'screen'
              ? '1'
              : v),
        },
        'contact': boot('contact', lighting.contact !== false),
        'receiver mask': boot('mask', lighting.receiverMask !== false),
        'taa pass': boot('taa', lighting.taa !== false),
        'fixed': {
          type: 'text',
          get: () => `cascades ${lighting.cascades ?? 3} · ${lighting.resolution ?? 'auto'} px · exposure ${lighting.exposure ?? 1}`,
        },
      },
    }
  }
  schema.engine = {
    type: 'folder',
    items: {
      'tier ↻': {
        type: 'select',
        options: [...TIERS],
        buttons: true,
        get: () => params.get('tier') ?? engine.gpu?.tier ?? 'mid',
        set: v => reloadWith('tier', v),
      },
      'render scale': {
        type: 'monitor',
        get: () => engine.renderScale,
      },
      'status': {
        type: 'text',
        get: () => `${engine.status} · ${engine.gpu?.tier ?? '—'} · ${engine.canvas.width}×${engine.canvas.height}`,
      },
    },
  }
  const form = controls(schema)
  let shown = ''
  return {
    body: h('div', '', ...(debug
      ? [
          h('h4', '', 'view mode'),
          tiles,
        ]
      : []), form.el),
    slow() {
      form.refresh()
      if (!debug || shown === debug.view)
        return
      shown = debug.view
      tiles.replaceChildren(...debug.views().map((v) => {
        const b = h('button', `tile${v === shown
          ? ' on'
          : ''}`, h('i', `ic ic-${v}`), v)
        b.addEventListener('click', () => void debug.setView(v))
        return b
      }))
    },
  }
}
