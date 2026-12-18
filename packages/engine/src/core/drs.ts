/** Frame work time target (main-thread CPU + GPU), not the rAF interval: browsers may cap presentation (Safari at 60 Hz). */
export const FRAME_BUDGET_MS = 1000 / 120
const STEP = 0.05
const DOWN_WINDOW = 15
const UP_FRAMES = 60
const UP_RATIO = 0.85

/** Render scale in 0.05 steps between `min` and 1. Drops when the median since the last change is over budget, raises after 60 frames in a row under 85%. */
export function createDrs(min: number, budget = FRAME_BUDGET_MS) {
  let since = 0
  let over = 0
  let under = 0
  const drs = {
    scale: 1,
    min,
    /** One frame's work time in ms. True when the scale changed. */
    sample(ms: number): boolean {
      since++
      if (ms > budget)
        over++
      under = ms < budget * UP_RATIO
        ? under + 1
        : 0
      // The upper median exceeds budget iff at least half the samples do.
      // Keep that exact predicate without retaining and sorting the entire flight.
      const down = since >= DOWN_WINDOW && over * 2 >= since && drs.scale > drs.min
      const up = under >= UP_FRAMES && drs.scale < 1
      if (!down && !up)
        return false
      drs.scale = Math.min(1, Math.max(drs.min, Math.round((drs.scale + (up
        ? STEP
        : -STEP)) * 20) / 20))
      since = 0
      over = 0
      under = 0
      return true
    },
  }
  return drs
}
