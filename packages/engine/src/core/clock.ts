import { SIM_STEP } from '../gpu/conventions'

export type ClockStatus = 'running' | 'paused' | 'stepping'

const MAX_STEPS = 4

/** Fixed 1/120 s simulation steps. Time is steps × SIM_STEP, so it never drifts and replays bit-exact. */
export function createClock(onStep: (dt: number) => void = () => {}) {
  let last: number | undefined
  let acc = 0
  let steps = 0
  const advance = (n: number): void => {
    for (let i = 0; i < n; i++) {
      steps++
      onStep(SIM_STEP)
    }
  }
  const clock = {
    status: 'running' as ClockStatus,
    get steps(): number {
      return steps
    },
    get time(): number {
      return steps * SIM_STEP
    },
    /** Render interpolation between the last two steps. */
    get alpha(): number {
      return acc / SIM_STEP
    },
    /** Per animation frame, with the rAF timestamp in ms. Beyond MAX_STEPS the backlog is dropped. */
    tick(now: number): void {
      const dt = last === undefined
        ? 0
        : (now - last) / 1000
      last = now
      if (clock.status !== 'running')
        return
      acc += dt
      const n = Math.min(MAX_STEPS, Math.floor(acc / SIM_STEP))
      advance(n)
      acc = n === MAX_STEPS
        ? acc % SIM_STEP
        : acc - n * SIM_STEP
    },
    pause(): void {
      clock.status = 'paused'
    },
    resume(): void {
      clock.status = 'running'
    },
    /** Exactly n steps from a paused clock, alpha 0. */
    step(n: number): void {
      clock.status = 'stepping'
      acc = 0
      advance(n)
      clock.status = 'paused'
    },
    /** Back to step 0, paused: the start state for deterministic checks. */
    reset(): void {
      clock.status = 'paused'
      steps = acc = 0
    },
  }
  return clock
}

export type Clock = ReturnType<typeof createClock>
