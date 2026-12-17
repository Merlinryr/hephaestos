import type { Engine } from '../core/engine'
import type { SceneGpu } from '../scene/gpu'
import type { Handle } from '../scene/store'
import type { Vec3 } from '../utils/mat4'
import type { Quat } from '../utils/quat'
import type { Transform } from '../wasm/layout.gen'
import type { DebugDraw } from './draw'
import { cameraBasis } from '../core/camera'
import { qaxis, qconj, qmul, qnormalize } from '../utils/quat'

export type GizmoMode = 'translate' | 'rotate' | 'scale'
export type GizmoSpace = 'world' | 'local'
type Part = 'x' | 'y' | 'z' | 'yz' | 'xz' | 'xy' | 'xyz'
interface Ray { o: Vec3, d: Vec3 }

const SNAP = { translate: 0.25, rotate: Math.PI / 12, scale: 0.1 }
const COLORS = ['#ff3020', '#30e040', '#3060ff']
const ACTIVE = '#ffd030'
const AXES: Part[] = ['x', 'y', 'z']
const PLANES: Part[] = ['yz', 'xz', 'xy']

const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: Vec3): Vec3 => add([0, 0, 0], a, 1 / (Math.hypot(...a) || 1))
function snapTo(v: number, step: number, on: boolean): number {
  return on
    ? Math.round(v / step) * step
    : v
}

/** Parameter t on the line p + t·u closest to the ray, and the gap between them. */
function closest(p: Vec3, u: Vec3, r: Ray): { t: number, gap: number } {
  const w = sub(p, r.o)
  const b = dot(u, r.d)
  const den = 1 - b * b || 1e-9
  const t = (b * dot(r.d, w) - dot(u, w)) / den
  const s = (dot(r.d, w) - b * dot(u, w)) / den
  return {
    t,
    gap: Math.hypot(...sub(add(p, u, t), add(r.o, r.d, s))),
  }
}

function onPlane(c: Vec3, n: Vec3, r: Ray): Vec3 | undefined {
  const den = dot(n, r.d)
  const s = Math.abs(den) < 1e-6
    ? -1
    : dot(n, sub(c, r.o)) / den
  return s > 0
    ? add(r.o, r.d, s)
    : undefined
}

/**
 * R6 gizmos for the selected instance: translate (axes + planes), rotate (rings), scale (uniform: the scene's
 * Transform has one scale). World or local space, snapping (0.25 m, 15°, 0.1) when on or with Ctrl held.
 * Constant screen size, drawn with on-top debug lines, picked by analytic rays on the CPU.
 * A drag is one undo step (scene begin/end); edits go through setTransform, converted to the parent's space.
 */
export function createGizmo(engine: Engine, world: SceneGpu, draw: DebugDraw, selected: () => Handle) {
  const scene = world.scene
  const state = { mode: 'translate' as GizmoMode, space: 'world' as GizmoSpace, snap: false }
  let hover: Part | undefined
  let drag: { part: Part, h: Handle, c0: Vec3, t0: number, p0: Vec3, local: Transform, linear: number[], rot: Quat, snap: boolean } | undefined

  const worldRot = (h: Handle): Quat => {
    const e = scene.get(h)!
    return e.parent === undefined
      ? e.transform.rot
      : qmul(worldRot(e.parent), e.transform.rot)
  }
  const frame = () => {
    const h = selected()
    if (!scene.valid(h))
      return undefined
    const w = scene.get(h)!.world
    const c: Vec3 = [w[3]!, w[7]!, w[11]!]
    const axes: Vec3[] = state.space === 'world'
      ? [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ]
      : [0, 1, 2].map(k => norm([w[k]!, w[4 + k]!, w[8 + k]!]))
    const cam = engine.camera
    const size = Math.hypot(...sub(c, cam.position)) * Math.tan(cam.fovY / 2) * 0.3
    return { h, c, axes, size }
  }
  type Frame = NonNullable<ReturnType<typeof frame>>

  const rayAt = (x: number, y: number): Ray => {
    const { canvas, camera } = engine
    const { s, u, f } = cameraBasis(camera)
    const t = Math.tan(camera.fovY / 2)
    const nx = (x / canvas.clientWidth * 2 - 1) * t * canvas.clientWidth / canvas.clientHeight
    const ny = (1 - y / canvas.clientHeight * 2) * t
    return {
      o: camera.position,
      d: norm(add(add(f, s, nx), u, ny)),
    }
  }
  /** CSS pixels of a world point (for agents and tests). */
  const screen = (p: Vec3): [number, number] => {
    const { canvas, camera } = engine
    const { s, u, f } = cameraBasis(camera)
    const d = sub(p, camera.position)
    const t = Math.tan(camera.fovY / 2) * dot(d, f)
    return [(dot(d, s) / (t * canvas.clientWidth / canvas.clientHeight) * 0.5 + 0.5) * canvas.clientWidth, (0.5 - dot(d, u) / t * 0.5) * canvas.clientHeight]
  }

  const hit = (g: Frame, r: Ray): Part | undefined => {
    const tol = g.size * 0.1
    const near: [number, Part][] = []
    if (state.mode !== 'rotate') {
      AXES.forEach((part, k) => {
        const { t, gap } = closest(g.c, g.axes[k]!, r)
        if (t > 0.15 * g.size && t < 1.1 * g.size && gap < tol)
          near.push([gap, part])
      })
    }
    if (state.mode === 'translate') {
      PLANES.forEach((part, k) => {
        const p = onPlane(g.c, g.axes[k]!, r)
        const [a, b] = [0, 1, 2].filter(i => i !== k).map(i => p && dot(sub(p, g.c), g.axes[i]!))
        if (a !== undefined && b !== undefined && a > 0.2 * g.size && a < 0.45 * g.size && b > 0.2 * g.size && b < 0.45 * g.size)
          near.push([0, part])
      })
    }
    if (state.mode === 'rotate') {
      AXES.forEach((part, k) => {
        const p = onPlane(g.c, g.axes[k]!, r)
        const gap = p && Math.abs(Math.hypot(...sub(p, g.c)) - g.size)
        if (gap !== undefined && gap < tol)
          near.push([gap, part])
      })
    }
    if (state.mode === 'scale' && Math.hypot(...cross(sub(g.c, r.o), r.d)) < g.size * 0.15)
      near.push([0, 'xyz'])
    return near.sort((a, b) => a[0] - b[0])[0]?.[1]
  }

  // The drag's reference: along the axis (t), or a point on the handle's plane (p).
  const anchor = (g: Frame, part: Part, r: Ray): { t: number, p: Vec3 } | undefined => {
    const k = 'xyz'.indexOf(part)
    if (part.length === 1 && state.mode !== 'rotate')
      return { t: closest(g.c, g.axes[k]!, r).t, p: g.c }
    const n = part === 'xyz'
      ? cameraBasis(engine.camera).f
      : part.length === 1
        ? g.axes[k]!
        : g.axes[[0, 1, 2].find(i => !part.includes('xyz'[i]!))!]!
    const p = onPlane(g.c, n, r)
    return p && { t: 0, p }
  }

  const apply = (g: Frame, r: Ray, ctrl: boolean): void => {
    const d = drag!
    // Measure from the drag-start center: the current one follows the edit and would feed it back.
    g = { ...g, c: d.c0 }
    const a = anchor(g, d.part, r)
    if (!a)
      return
    const snap = d.snap !== ctrl
    const t = structuredClone(d.local)
    const toLocal = (v: Vec3): Vec3 => {
      const m = d.linear
      const s2 = m[0]! * m[0]! + m[4]! * m[4]! + m[8]! * m[8]!
      return [0, 1, 2].map(j => (m[j]! * v[0] + m[4 + j]! * v[1] + m[8 + j]! * v[2]) / s2) as Vec3
    }
    if (state.mode === 'translate') {
      let delta: Vec3 = [0, 0, 0]
      if (d.part.length === 1) {
        const k = 'xyz'.indexOf(d.part)
        delta = add(delta, g.axes[k]!, snapTo(a.t - d.t0, SNAP.translate, snap))
      }
      else {
        for (const ch of d.part) {
          const axis = g.axes['xyz'.indexOf(ch)]!
          delta = add(delta, axis, snapTo(dot(sub(a.p, d.p0), axis), SNAP.translate, snap))
        }
      }
      t.pos = add(d.local.pos, toLocal(delta))
    }
    else if (state.mode === 'rotate') {
      const n = g.axes['xyz'.indexOf(d.part)]!
      const [v0, v1] = [
        sub(d.p0, g.c),
        sub(a.p, g.c),
      ]
      const angle = snapTo(Math.atan2(dot(n, cross(v0, v1)), dot(v0, v1)), SNAP.rotate, snap)
      t.rot = qnormalize(qmul(qmul(qmul(qconj(d.rot), qaxis(n, angle)), d.rot), d.local.rot))
    }
    else {
      const f = d.part === 'xyz'
        ? Math.hypot(...sub(a.p, g.c)) / (Math.hypot(...sub(d.p0, g.c)) || 1)
        : a.t / (Math.abs(d.t0) > 1e-6
          ? d.t0
          : 1)
      t.scale = Math.max(0.01, snapTo(d.local.scale * f, SNAP.scale, snap))
    }
    scene.setTransform(d.h, t)
  }

  const canvas = engine.canvas
  const end = (): void => {
    if (drag)
      scene.end()
    drag = undefined
  }
  canvas.addEventListener('pointermove', (e) => {
    const g = frame()
    if (!g)
      return void (hover = undefined)
    if (drag)
      apply(g, rayAt(e.offsetX, e.offsetY), e.ctrlKey)
    else hover = hit(g, rayAt(e.offsetX, e.offsetY))
  })
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)
  window.addEventListener('blur', end)
  window.addEventListener('keydown', (e) => {
    if (engine.camera.mode === 'fly' || e.target instanceof HTMLInputElement)
      return
    const mode = ({ KeyW: 'translate', KeyE: 'rotate', KeyR: 'scale' } as const)[e.code as 'KeyW']
    if (mode)
      state.mode = mode
    if (e.code === 'KeyX') {
      state.space = state.space === 'world'
        ? 'local'
        : 'world'
    }
  })

  return {
    state,
    /** Claims a press on a handle (camera controls ask first). */
    down(e: PointerEvent): boolean {
      const g = frame()
      const r = rayAt(e.offsetX, e.offsetY)
      const part = g && hit(g, r)
      const a = part && anchor(g, part, r)
      if (!g || !part || !a)
        return false
      const e0 = scene.get(g.h)!
      const p = e0.parent
      drag = {
        part,
        h: g.h,
        c0: g.c,
        t0: a.t,
        p0: a.p,
        local: structuredClone(e0.transform),
        linear: p === undefined
          ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
          : scene.get(p)!.world,
        rot: p === undefined
          ? [0, 0, 0, 1]
          : worldRot(p),
        snap: state.snap,
      }
      scene.begin()
      canvas.setPointerCapture(e.pointerId)
      return true
    },
    get dragging(): boolean {
      return !!drag
    },
    /** Draws this frame's gizmo (on top, constant screen size). */
    draw(): void {
      const g = frame()
      if (!g)
        return
      const color = (part: Part, k: number): string => (drag?.part ?? hover) === part
        ? ACTIVE
        : COLORS[k]!
      g.axes.forEach((axis, k) => {
        const part = AXES[k]!
        const o = {
          color: color(part, k),
          onTop: true,
        }
        if (state.mode === 'rotate') {
          const [u, v] = g.axes.filter((_, i) => i !== k)
          return draw.circle(g.c, u!, v!, g.size, o, 48)
        }
        const tip = add(g.c, axis, g.size)
        draw.line(add(g.c, axis, 0.15 * g.size), tip, o)
        const [u, v] = g.axes.filter((_, i) => i !== k)
        for (const side of [u!, v!]) {
          for (const sign of [1, -1])
            draw.line(tip, add(add(g.c, axis, 0.85 * g.size), side, sign * 0.06 * g.size), o)
        }
        if (state.mode === 'translate') {
          const plane = PLANES[k]!
          const q = (i: number, j: number): Vec3 => add(add(g.c, u!, i * g.size), v!, j * g.size)
          const po = {
            color: color(plane, k),
            onTop: true,
          }
          draw.line(q(0.2, 0.2), q(0.45, 0.2), po)
          draw.line(q(0.45, 0.2), q(0.45, 0.45), po)
          draw.line(q(0.45, 0.45), q(0.2, 0.45), po)
          draw.line(q(0.2, 0.45), q(0.2, 0.2), po)
        }
      })
      if (state.mode === 'scale') {
        draw.box(g.c, [0.1 * g.size, 0.1 * g.size, 0.1 * g.size], {
          color: (drag?.part ?? hover) === 'xyz'
            ? ACTIVE
            : '#e0e0e0',
          onTop: true,
        })
      }
    },
    /** Mode, space, snap, and the screen points (CSS px) of the axis handles. */
    get() {
      const g = frame()
      return {
        ...state,
        visible: !!g,
        center: g?.c,
        screen: g && screen(g.c),
        size: g?.size,
        handles: g && Object.fromEntries(AXES.map((part, k) => [
          part,
          screen(add(g.c, g.axes[k]!, 0.75 * g.size)),
        ])),
      }
    },
  }
}
