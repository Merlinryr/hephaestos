import type { Engine } from '../core/engine'
import type { SceneGpu } from '../scene/gpu'
import { FRAME_BUDGET_MS } from '../core/drs'
import { cullingCounters } from '../render/geometry/culling'
import { InstanceGpuLayout } from '../wasm/layout.gen'

/** Architecture §5: the dev-only debug overlay passes share 0.2 ms of GPU on Desktop-mid. */
export const OVERLAY_BUDGET_MS = 0.2
const OVERLAY = /^debug\.(?!solids)|^view\./

let draws = 0
let dispatches = 0
let patched = false
// Dev only: count draw and dispatch calls by wrapping the pass encoders once.
function countCalls(): void {
  if (patched)
    return
  patched = true
  const wrap = <T extends object>(proto: T, names: (keyof T)[], bump: () => void): void => {
    for (const n of names) {
      const fn = proto[n] as (...a: unknown[]) => unknown
      Object.defineProperty(proto, n, {
        value(this: unknown, ...a: unknown[]) {
          bump()
          return fn.apply(this, a)
        },
      })
    }
  }
  wrap(GPURenderPassEncoder.prototype, [
    'draw',
    'drawIndexed',
    'drawIndirect',
    'drawIndexedIndirect',
  ], () => draws++)
  wrap(GPUComputePassEncoder.prototype, ['dispatchWorkgroups', 'dispatchWorkgroupsIndirect'], () => dispatches++)
}

/** R10/R11: one JSON snapshot for the overlay and `__heph.stats()`. Rates are over the last 120 animation frames. */
export function createStats(engine: Engine, world: SceneGpu) {
  countCalls()
  // Per animation frame: the interval, and the graph frame and call counters (a window of 2 s at 60 fps).
  const samples: { t: number, frame: number, draws: number, dispatches: number }[] = []
  const tick = (t: number): void => {
    samples.push({
      t,
      frame: engine.graph.uniforms.frame,
      draws,
      dispatches,
    })
    if (samples.length > 120)
      samples.shift()
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)

  return () => {
    const [first, last] = [
      samples[0],
      samples.at(-1),
    ]
    const frames = first && last
      ? Math.max(1, last.frame - first.frame)
      : 1
    const perFrame = {
      draws: first && last
        ? (last.draws - first.draws) / frames
        : 0,
      dispatches: first && last
        ? (last.dispatches - first.dispatches) / frames
        : 0,
    }
    const intervals = samples.slice(1).map((x, i) => x.t - samples[i]!.t).sort((a, b) => a - b)
    const interval = intervals[intervals.length >> 1] ?? 0
    const { frame: total, ...passes } = engine.graph.profile()
    const live = world.scene.query().length
    // M06 R9: GPU culling counts when the frame culls, a few frames late.
    const culled = cullingCounters()
    const rows = Object.entries(passes).map(([name, t]) => ({
      name,
      ...t,
      ...(OVERLAY.test(name) && { overlay: true }),
    }))
    return {
      fps: interval
        ? Math.round(1000 / interval)
        : 0,
      frameMs: +interval.toFixed(2),
      cpuMs: total?.cpuMs ?? 0,
      gpuMs: total?.gpuMs ?? 0,
      budgetMs: +FRAME_BUDGET_MS.toFixed(2),
      overlayMs: +rows.filter(r => r.overlay).reduce((s, r) => s + r.gpuMs, 0).toFixed(3),
      overlayBudgetMs: OVERLAY_BUDGET_MS,
      renderScale: engine.renderScale,
      tier: engine.gpu?.tier,
      cpuDrawCalls: Math.round(perFrame.draws),
      dispatches: Math.round(perFrame.dispatches),
      instances: live,
      visible: culled?.drawn ?? live,
      frustumCulled: culled?.frustumCulled ?? 0,
      occlusionCulled: culled?.occlusionCulled ?? 0,
      // Graph resources (the debug line buffer included) plus the scene instances.
      vramBytes: engine.graph.dump().memoryBytes + world.scene.capacity * InstanceGpuLayout.size,
      passes: rows,
    }
  }
}

export type Stats = ReturnType<ReturnType<typeof createStats>>
