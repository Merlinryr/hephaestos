import type { HudCtx } from './hud'
import { h } from '../../utils/dom'
import { segmented, toggle } from '../atoms/toggle'
import { axisWidget } from '../molecules/axis-widget'
import { picker } from '../molecules/picker'
import { tag } from './scene-graph-panel'

/** On the canvas: framing brackets, a gizmo/camera/view toolbar, the orientation sphere and a selection readout. */
export function viewport({ engine, world, debug, last }: HudCtx): { el: HTMLElement, tick: () => void } {
  const el = h('div', 'vp', ...['tl', 'tr', 'bl', 'br'].map(c => h('i', `bracket-c ${c}`)))
  const readout = h('div', 'vp-stats')
  el.append(readout)
  if (!debug) {
    return {
      el,
      tick: () => readout.textContent = `${last().fps} fps · gpu ${last().gpuMs.toFixed(2)} ms`,
    }
  }
  const g = debug.gizmo
  const ctl = debug.controls
  const mode = segmented(['translate', 'rotate', 'scale'], v => g.mode = v as typeof g.mode)
  const space = segmented(['world', 'local'], v => g.space = v as typeof g.space)
  const snap = toggle(v => g.snap = v, 'snap')
  const cam = segmented(['orbit', 'fly', 'top'], v => ctl.aim({ mode: v as 'orbit' }))
  const view = picker('', debug.views(), debug.view, v => void debug.setView(v))
  const axis = axisWidget(engine, ctl, 104)
  const sel = h('div', 'vp-sel')
  el.append(h('div', 'vp-bar', mode.el, space.el, snap.el, h('span', 'sep'), cam.el, h('span', 'sep'), view.el), h('div', 'vp-axis', axis.el), sel)
  let frame = 0
  return {
    el,
    tick() {
      axis.draw()
      if (frame++ % 10)
        return
      mode.set(g.mode)
      space.set(g.space)
      snap.set(g.snap)
      cam.set(ctl.goal().mode)
      view.set(debug.view)
      const s = last()
      readout.textContent = `${s.fps} fps · ${s.frameMs.toFixed(1)} ms · gpu ${s.gpuMs.toFixed(2)} · ${s.cpuDrawCalls} draws · ${s.visible}/${s.instances} visible`
      const hd = debug.selected()
      sel.hidden = !world.scene.valid(hd)
      if (!sel.hidden) {
        const { world: w, mesh } = world.scene.get(hd)!
        const name = Object.entries(world.meshes.names).find(([, v]) => v === mesh)?.[0] ?? `mesh ${mesh}`
        sel.textContent = `◉ ${tag(hd)} ${name}   x ${w[3]!.toFixed(2)}  y ${w[7]!.toFixed(2)}  z ${w[11]!.toFixed(2)}   [${g.mode} · ${g.space}${g.snap ? ' · snap' : ''}]`
      }
    },
  }
}
