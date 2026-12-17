import type { Camera } from '@heph/engine'
import type { HudCtx, Panel } from './hud'
import { h } from '../../utils/dom'
import { axisWidget } from '../molecules/axis-widget'
import { controls } from '../molecules/controls'

const DEG = 180 / Math.PI
/** Yaw, pitch looking along each axis' opposite (the view from that side). */
export const VIEWS: Record<string, [number, number]> = {
  front: [0, 0],
  back: [Math.PI, 0],
  right: [Math.PI / 2, 0],
  left: [-Math.PI / 2, 0],
  top: [0, -Math.PI / 2 + 0.01],
  bottom: [0, Math.PI / 2 - 0.01],
  iso: [Math.PI / 4, -0.6155],
}

/** The camera as controls: mode, lens, orbit angles, target and position, preset views and a draggable axis sphere. */
export function cameraPanel({ engine, debug }: HudCtx): Panel {
  const ctl = debug!.controls
  const goal = (): Camera => ctl.goal()
  const aim = (p: Partial<Camera>): void => ctl.aim(p)
  const sphere = axisWidget(engine, ctl, 150)
  const form = controls({
    mode: {
      type: 'select',
      options: ['orbit', 'fly', 'top', 'locked'],
      buttons: true,
      get: () => goal().mode,
      set: v => aim({ mode: v as Camera['mode'] }),
    },
    lens: {
      type: 'folder',
      items: {
        'fov °': {
          type: 'number',
          min: 10,
          max: 120,
          step: 0.5,
          get: () => goal().fovY * DEG,
          set: v => aim({ fovY: v / DEG }),
        },
        'near': {
          type: 'number',
          min: 0.01,
          max: 2,
          step: 0.01,
          get: () => goal().near,
          set: v => aim({ near: v }),
        },
      },
    },
    orbit: {
      type: 'folder',
      items: {
        'yaw °': {
          type: 'number',
          min: -180,
          max: 180,
          step: 0.5,
          get: () => ((goal().yaw * DEG + 540) % 360) - 180,
          set: v => aim({ yaw: v / DEG }),
        },
        'pitch °': {
          type: 'number',
          min: -89,
          max: 89,
          step: 0.5,
          get: () => goal().pitch * DEG,
          set: v => aim({ pitch: v / DEG }),
        },
        'distance': {
          type: 'number',
          min: 0.2,
          max: 200,
          step: 0.1,
          get: () => goal().distance,
          set: v => aim({ distance: v }),
        },
        'target': {
          type: 'vector',
          step: 0.02,
          pad: [0, 2],
          get: () => goal().target,
          set: v => aim({ target: v as Camera['target'] }),
        },
      },
    },
    fly: {
      type: 'folder',
      open: false,
      items: {
        position: {
          type: 'vector',
          step: 0.02,
          pad: [0, 2],
          get: () => goal().position,
          set: v => aim({ position: v as Camera['position'], mode: 'fly' }),
        },
      },
    },
    views: {
      type: 'buttons',
      items: Object.fromEntries(Object.entries(VIEWS).map(([k, [yaw, pitch]]) => [
        k,
        () => aim({
          yaw,
          pitch,
          mode: goal().mode === 'top'
            ? 'orbit'
            : goal().mode,
        }),
      ])),
    },
    io: {
      type: 'buttons',
      items: {
        'copy json': () => void navigator.clipboard.writeText(JSON.stringify(engine.camera)),
        'focus sel': () => debug!.focus(),
      },
    },
    live: {
      type: 'text',
      get: () => `pos ${engine.camera.position.map(v => v.toFixed(2)).join(', ')}`,
    },
  })
  return {
    body: h('div', '', sphere.el, h('p', 'dim center', 'drag the sphere to orbit · click an axis to look along it · Tab: orbit ↔ fly'), form.el),
    tick: sphere.draw,
    slow: form.refresh,
  }
}
