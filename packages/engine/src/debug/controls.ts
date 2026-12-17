import type { Camera } from '../core/camera'
import type { Engine } from '../core/engine'
import type { Vec3 } from '../utils/mat4'
import { cameraBasis, resolveCamera } from '../core/camera'

const ROTATE = 0.005
const DAMPING = 18
const PITCH = Math.PI / 2 - 0.01

/**
 * R2 viewport controls on the canvas. Input moves a goal camera; each animation frame eases the engine camera to it.
 * Own listeners, not core Input: its deltas are consumed per simulation step, and the viewer must work while paused.
 * Orbit: LMB / one finger rotates, MMB or Shift+LMB / two fingers pan, wheel / pinch dollies to the cursor.
 * Fly: click locks the pointer, WASD + QE move, wheel sets the speed. Tab switches orbit ↔ fly with no jump.
 * `grab(e)` lets the gizmo or picking claim a press first.
 */
export function createCameraControls(engine: Engine, grab: (e: PointerEvent) => boolean = () => false) {
  const canvas = engine.canvas
  let goal: Camera = structuredClone(engine.camera)
  let seen = engine.camera
  let speed = 4
  const keys = new Set<string>()
  const pointers = new Map<number, { x: number, y: number }>()
  let drag: 'rotate' | 'pan' | undefined

  const along = (p: Vec3, d: Vec3, k: number): Vec3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k]
  const rotate = (dx: number, dy: number): void => {
    goal.yaw -= dx * ROTATE
    goal.pitch = Math.max(-PITCH, Math.min(PITCH, goal.pitch - dy * ROTATE))
  }
  const pan = (dx: number, dy: number): void => {
    const { s, u } = cameraBasis(goal)
    const k = goal.distance * Math.tan(goal.fovY / 2) * 2 / canvas.clientHeight
    goal.target = along(along(goal.target, s, -dx * k), u, dy * k)
  }
  // Dolly towards the point under the cursor on the plane through the target, facing the camera.
  const dolly = (factor: number, x: number, y: number): void => {
    const { s, u } = cameraBasis(goal)
    const h = Math.tan(goal.fovY / 2) * goal.distance
    const ndc = [x / canvas.clientWidth * 2 - 1, 1 - y / canvas.clientHeight * 2]
    const aspect = canvas.clientWidth / canvas.clientHeight
    const cursor = along(along(goal.target, s, ndc[0]! * h * aspect), u, ndc[1]! * h)
    const next = Math.max(goal.near * 4, goal.distance * factor)
    goal.target = along(goal.target, [cursor[0] - goal.target[0], cursor[1] - goal.target[1], cursor[2] - goal.target[2]], 1 - next / goal.distance)
    goal.distance = next
  }

  const down = (e: PointerEvent): void => {
    if (grab(e))
      return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY })
    if (goal.mode === 'fly' && e.pointerType === 'mouse')
      void canvas.requestPointerLock()
    drag = e.button === 1 || (e.button === 0 && e.shiftKey)
      ? 'pan'
      : 'rotate'
  }
  const move = (e: PointerEvent): void => {
    if (goal.mode === 'locked')
      return
    if (goal.mode === 'fly' && document.pointerLockElement === canvas)
      return rotate(e.movementX, e.movementY)
    const last = pointers.get(e.pointerId)
    if (!last)
      return
    const [dx, dy] = [e.offsetX - last.x, e.offsetY - last.y]
    if (pointers.size === 2) {
      const [a, b] = [
        ...pointers.values(),
      ]
      const before = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY })
      const [c, d] = [
        ...pointers.values(),
      ]
      pan(dx / 2, dy / 2)
      dolly(before / Math.max(1, Math.hypot(c!.x - d!.x, c!.y - d!.y)), (c!.x + d!.x) / 2, (c!.y + d!.y) / 2)
      return
    }
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY })
    if (goal.mode === 'top' || (drag === 'pan' && goal.mode !== 'fly'))
      pan(dx, dy)
    else rotate(dx, dy)
  }
  const up = (e: PointerEvent): void => {
    pointers.delete(e.pointerId)
    drag = undefined
  }
  const wheel = (e: WheelEvent): void => {
    e.preventDefault()
    if (goal.mode === 'fly')
      speed = Math.max(0.25, speed * Math.exp(-e.deltaY * 0.001))
    else if (goal.mode !== 'locked')
      dolly(Math.exp(e.deltaY * 0.001), e.offsetX, e.offsetY)
  }
  const key = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement)
      return
    if (e.type === 'keyup')
      return void keys.delete(e.code)
    keys.add(e.code)
    if (e.code === 'Tab' && (goal.mode === 'orbit' || goal.mode === 'fly')) {
      e.preventDefault()
      // Switch from where the camera is now, so nothing jumps.
      goal = resolveCamera({
        ...structuredClone(engine.camera),
        mode: goal.mode === 'orbit'
          ? 'fly'
          : 'orbit',
      })
      Object.assign(engine.camera, structuredClone(goal))
      if (goal.mode === 'orbit')
        document.exitPointerLock()
    }
  }

  const listeners: [EventTarget, string, (e: never) => void][] = [
    [canvas, 'pointerdown', down],
    [canvas, 'pointermove', move],
    [canvas, 'pointerup', up],
    [canvas, 'pointercancel', up],
    [canvas, 'wheel', wheel],
    [window, 'keydown', key],
    [window, 'keyup', key],
    [
      window,
      'blur',
      () => keys.clear(),
    ],
  ]
  for (const [t, type, fn] of listeners) t.addEventListener(type, fn as EventListener, { passive: false })

  let last = performance.now()
  let raf = 0
  const frame = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    raf = requestAnimationFrame(frame)
    // An agent or a scene load replaced the camera: it becomes the goal.
    if (engine.camera !== seen)
      goal = structuredClone(seen = engine.camera)
    if (goal.mode === 'fly') {
      const { s, f } = cameraBasis(goal)
      const axis = (a: string, b: string): number => +keys.has(a) - +keys.has(b)
      goal.position = along(along(along(goal.position, f, axis('KeyW', 'KeyS') * speed * dt), s, axis('KeyD', 'KeyA') * speed * dt), [0, 1, 0], axis('KeyE', 'KeyQ') * speed * dt)
    }
    resolveCamera(goal)
    const c = engine.camera
    const k = 1 - Math.exp(-DAMPING * dt)
    const ease = (a: number, b: number): number => Math.abs(b - a) < 1e-5
      ? b
      : a + (b - a) * k
    c.mode = goal.mode
    c.fovY = goal.fovY
    c.near = goal.near
    c.yaw = ease(c.yaw, goal.yaw)
    c.pitch = ease(c.pitch, goal.pitch)
    c.distance = ease(c.distance, goal.distance)
    c.target = c.target.map((v, i) => ease(v, goal.target[i]!)) as Vec3
    c.position = c.position.map((v, i) => ease(v, goal.position[i]!)) as Vec3
    resolveCamera(c)
  }
  raf = requestAnimationFrame(frame)

  return {
    /** Orbit around a point at a distance (F: focus the selection). */
    focus(target: Vec3, distance: number): void {
      Object.assign(goal, {
        target,
        distance,
        mode: goal.mode === 'fly'
          ? 'orbit'
          : goal.mode,
      })
    },
    /** Eases the camera towards these fields (debug HUD: view axes, mode, lens). */
    aim(p: Partial<Camera>): void {
      Object.assign(goal, p)
    },
    goal: () => goal,
    dispose(): void {
      cancelAnimationFrame(raf)
      for (const [t, type, fn] of listeners) t.removeEventListener(type, fn as EventListener)
    },
  }
}
