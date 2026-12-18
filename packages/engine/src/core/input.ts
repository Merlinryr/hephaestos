/** `dx`, `dy` and `wheel` accumulate until a fixed step consumes them, so no motion is lost or applied twice. */
export interface Input {
  pointer: { x: number, y: number, dx: number, dy: number, buttons: number }
  wheel: number
  /** `KeyboardEvent.code` of every key held down. */
  keys: Record<string, true>
  touches: Record<number, { x: number, y: number }>
  locked: boolean
}

/** Events accumulate between frames; `sample()` fills one plain object per frame, so gameplay code never registers handlers. */
export function createInput(canvas: HTMLCanvasElement, onInput: () => void = () => {}) {
  const state: Input = {
    pointer: { x: 0, y: 0, dx: 0, dy: 0, buttons: 0 },
    wheel: 0,
    keys: {},
    touches: {},
    locked: false,
  }
  let dx = 0
  let dy = 0
  let wheel = 0
  const p = state.pointer
  const abort = new AbortController()
  const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K, fn: (e: HTMLElementEventMap[K]) => void): void =>
    target.addEventListener(type, (e) => {
      fn(e as HTMLElementEventMap[K])
      onInput()
    }, { passive: type !== 'wheel', signal: abort.signal })
  // Canvas pixels, whatever the DPR or the tier's pixel cap.
  const point = (e: PointerEvent): void => {
    Object.assign(p, { x: e.offsetX * canvas.width / (canvas.clientWidth || 1), y: e.offsetY * canvas.height / (canvas.clientHeight || 1), buttons: e.buttons })
    if (e.pointerType === 'touch') {
      if (e.type === 'pointerup' || e.type === 'pointercancel')
        delete state.touches[e.pointerId]
      else
        state.touches[e.pointerId] = { x: p.x, y: p.y }
    }
  }
  canvas.style.touchAction = 'none'
  on(canvas, 'pointerdown', point)
  on(canvas, 'pointerup', point)
  on(canvas, 'pointercancel', point)
  on(canvas, 'pointermove', (e) => {
    point(e)
    dx += e.movementX
    dy += e.movementY
  })
  on(canvas, 'wheel', (e) => {
    e.preventDefault()
    wheel += e.deltaY
  })
  on(window, 'keydown', (e) => {
    state.keys[e.code] = true
  })
  on(window, 'keyup', (e) => {
    delete state.keys[e.code]
  })
  on(window, 'blur', () => {
    state.keys = {}
  })
  return {
    state,
    sample(): Input {
      p.dx += dx
      p.dy += dy
      state.wheel += wheel
      state.locked = document.pointerLockElement === canvas
      dx = dy = wheel = 0
      return state
    },
    /** After each fixed step. */
    consume(): void {
      p.dx = p.dy = state.wheel = 0
    },
    /** Fly camera. Browsers require a user gesture. */
    lock: (): Promise<void> => canvas.requestPointerLock() ?? Promise.resolve(),
    unlock: (): void => document.exitPointerLock(),
    dispose: (): void => abort.abort(),
  }
}

export type InputSource = ReturnType<typeof createInput>
