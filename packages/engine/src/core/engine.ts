import type { Gpu, GpuOptions } from '../gpu/device'
import type { Tier } from '../gpu/tier'
import type { Graph, Pass, Size } from '../graph'
import type { SceneGpu } from '../scene/gpu'
import type { Camera } from './camera'
import type { Clock } from './clock'
import type { Input, InputSource } from './input'
import { fitPixels, watchCanvas } from '../gpu/canvas'
import { label } from '../gpu/conventions'
import { createGpu } from '../gpu/device'
import { resolveTier, TIER_MAX_PIXELS, TIER_MIN_SCALE } from '../gpu/tier'
import { createGraph } from '../graph'
import { cameraUniforms, defaultCamera } from './camera'
import { createClock } from './clock'
import { createDrs } from './drs'
import { createInput } from './input'
import { log } from './log'

/** `paused` stops the render loop (benchmarks drive frames themselves); `hidden` is a running engine whose canvas is offscreen or in a background tab. The simulation clock has its own status. */
export type Status = 'booting' | 'running' | 'hidden' | 'paused' | 'lost' | 'error' | 'disposed'

/** `continuous` renders every animation frame; `on-demand` renders `refine` frames per invalidation (input, resize, `invalidate()`), then submits nothing. */
export type Schedule = 'continuous' | 'on-demand'

export interface EngineOptions extends GpuOptions {
  /** Called on every move to 'lost' or 'error', at boot or later. */
  onStop?: (status: 'lost' | 'error', reason: string) => void
  clear?: GPUColor
  passes?: Pass[]
  /** Gameplay: once per fixed step, with this frame's input. */
  update?: (dt: number, input: Input) => void
  /** Fixed render scale. Omitted: dynamic resolution while the clock runs, 1 while it is paused (deterministic captures). */
  renderScale?: number
  camera?: Camera
  /** Synced to the GPU once per frame, before the graph records. */
  scene?: SceneGpu
  /** Default: on-demand when the user prefers reduced motion, else continuous. */
  schedule?: Schedule
  /** Frames per invalidation in on-demand mode, e.g. to converge temporal passes. Default 1. */
  refine?: number
  /** `idle` boots at the low tier and runs the tier benchmark after the first frame. Ignored when `tier` is given. */
  calibrate?: 'boot' | 'idle'
}

export interface Engine {
  status: Status
  reason: string
  canvas: HTMLCanvasElement
  gpu: Gpu | undefined
  clock: Clock
  graph: Graph
  input: InputSource
  renderScale: number
  /** The active camera: plain data, written into the frame uniforms every frame. */
  camera: Camera
  scene: SceneGpu | undefined
  schedule: Schedule
  /** Records and submits one frame without advancing the clock. */
  render: () => void
  /** Requests `frames` more animation frames (on-demand hosts: after a scene or camera change). */
  invalidate: (frames?: number) => void
  /** Stops the loop, removes every listener and observer, destroys the device. Final. */
  dispose: () => void
  /** Exactly n fixed steps from a paused clock, then one frame. */
  step: (n: number) => void
  /** Deterministic start state: clock at step 0 and paused, graph at frame 0 with zeroed resources. */
  reset: () => void
  use: (passes: Pass[]) => Promise<void>
  pause: () => void
  resume: () => void
  setTier: (tier: Tier) => Promise<void>
}

export async function createEngine(canvas: HTMLCanvasElement, { clear = [0, 0, 0, 1], passes = [], onStop, update, renderScale, camera = defaultCamera(), scene, schedule, refine = 1, calibrate = 'boot', ...opts }: EngineOptions = {}): Promise<Engine> {
  let raf = 0
  let pending = 0
  let intersecting = true
  let draw = (_t0: number): void => {}
  const abort = new AbortController()
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const input = createInput(canvas, () => invalidate())
  const clock = createClock((dt) => {
    update?.(dt, input.state)
    input.consume()
  })
  const drs = createDrs(TIER_MIN_SCALE.low)
  const graph = createGraph(({ cpuMs, gpuMs }) => {
    if (renderScale === undefined && clock.status === 'running' && drs.sample(cpuMs + gpuMs))
      log(`render scale ${drs.scale}`)
  })
  const watch = watchCanvas(canvas, () => invalidate())
  const size = watch.size
  const io = new IntersectionObserver(([e]) => {
    intersecting = e?.isIntersecting ?? true
    visibility()
  })
  const engine: Engine = {
    status: 'booting',
    reason: '',
    canvas,
    gpu: undefined,
    clock,
    graph,
    input,
    renderScale: 1,
    camera,
    scene,
    schedule: schedule ?? (motion.matches
      ? 'on-demand'
      : 'continuous'),
    render: () => draw(performance.now()),
    invalidate,
    dispose() {
      const gpu = engine.gpu
      halt()
      draw = () => {}
      abort.abort()
      input.dispose()
      watch.dispose()
      io.disconnect()
      Object.assign(engine, { status: 'disposed', gpu: undefined })
      if (gpu) {
        gpu.device.onuncapturederror = null
        gpu.context.unconfigure()
        gpu.device.destroy()
      }
    },
    step(n) {
      clock.step(n)
      engine.render()
    },
    reset() {
      clock.reset()
      graph.reset()
    },
    use: list => graph.use(list),
    pause() {
      if (engine.status !== 'running' && engine.status !== 'hidden')
        return
      halt()
      engine.status = 'paused'
    },
    resume() {
      if (engine.status !== 'paused')
        return
      engine.status = 'hidden'
      visibility()
    },
    async setTier(tier) {
      if (!engine.gpu)
        throw new Error(`engine is ${engine.status}`)
      engine.gpu.tier = tier
      Object.assign(drs, { min: TIER_MIN_SCALE[tier], scale: 1 })
      await graph.restore(engine.gpu)
      log(`tier ${tier}`)
      engine.invalidate()
    },
  }
  io.observe(canvas)
  document.addEventListener('visibilitychange', visibility, { signal: abort.signal })
  if (!schedule) {
    motion.addEventListener('change', () => {
      engine.schedule = motion.matches
        ? 'on-demand'
        : 'continuous'
      invalidate()
    }, { signal: abort.signal })
  }
  function halt(): void {
    cancelAnimationFrame(raf)
    raf = 0
  }
  function wake(): void {
    if (engine.status === 'running' && !raf)
      raf = requestAnimationFrame(loop)
  }
  function invalidate(frames = refine): void {
    pending = Math.max(pending, frames)
    wake()
  }
  // After an idle or hidden spell the clock catches up at most MAX_STEPS steps.
  function loop(now: number): void {
    raf = 0
    const t0 = performance.now()
    input.sample()
    clock.tick(now)
    pending = Math.max(0, pending - 1)
    draw(t0)
    if (engine.schedule === 'continuous' || pending)
      wake()
  }
  // A running engine renders only while its canvas is on screen in a visible tab.
  function visibility(): void {
    const visible = intersecting && document.visibilityState === 'visible'
    if (engine.status === 'running' && !visible) {
      halt()
      engine.status = 'hidden'
    }
    else if (engine.status === 'hidden' && visible) {
      engine.status = 'running'
      invalidate()
    }
  }
  const stop = (status: 'lost' | 'error', reason: string): void => {
    halt()
    draw = () => {}
    Object.assign(engine, { status, reason })
    log(`${status}: ${reason}`)
    onStop?.(status, reason)
  }

  const frame = (gpu: Gpu) => (t0: number): void => {
    const { device, context } = gpu
    const output = fitPixels(size(), TIER_MAX_PIXELS[gpu.tier])
    if (canvas.width !== output[0] || canvas.height !== output[1])
      Object.assign(canvas, { width: output[0], height: output[1] })
    const scale = engine.renderScale = renderScale ?? (clock.status === 'running'
      ? drs.scale
      : 1)
    const render: Size = [
      Math.max(1, Math.round(output[0] * scale)),
      Math.max(1, Math.round(output[1] * scale)),
    ]
    graph.resize(render, output)
    Object.assign(graph.uniforms, { time: clock.time, alpha: clock.alpha })
    cameraUniforms(engine.camera, output[0] / output[1], graph.uniforms)
    if (import.meta.env.DEV)
      device.pushErrorScope('validation')
    const encoder = device.createCommandEncoder({
      label: label('frame', 'encoder'),
    })
    const target = context.getCurrentTexture()
    encoder.beginRenderPass({
      label: label('clear', 'pass'),
      colorAttachments: [
        {
          view: target.createView(),
          clearValue: clear,
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    }).end()
    engine.scene?.sync(gpu)
    graph.record(encoder, target, clock.status === 'running')
    device.queue.submit([
      encoder.finish(),
    ])
    graph.submitted(performance.now() - t0)
    if (import.meta.env.DEV)
      void device.popErrorScope().then(e => e && log(`frame: ${e.message}`))
  }

  // Boot, and the single retry after a device loss: a new adapter, device and context config, then the graph's restore().
  async function start(): Promise<void> {
    const deferred = calibrate === 'idle' && !opts.tier && !engine.gpu
    const gpu = await createGpu(canvas, {
      ...opts,
      ...(deferred && { tier: 'low' }),
      ...(engine.gpu && { tier: engine.gpu.tier }),
    })
    if (disposed())
      return gpu?.device.destroy()
    if (!gpu && engine.status === 'booting')
      return stop('error', 'webgpu-unsupported')
    if (!gpu)
      throw new Error('no WebGPU adapter')
    engine.gpu = gpu
    drs.min = TIER_MIN_SCALE[gpu.tier]
    void gpu.device.lost.then(info => engine.gpu === gpu && void recover(info.message))
    engine.scene?.restore(gpu)
    await graph.restore(gpu)
    if (disposed())
      return
    const render = frame(gpu)
    // First useful frame and input readiness are separate marks (M24 R3); calibration waits for the first frame.
    draw = (t0) => {
      render(t0)
      draw = render
      performance.mark('heph:first-frame')
      if (deferred) {
        setTimeout(() => void resolveTier(gpu).then(t => (engine.gpu === gpu && t !== gpu.tier)
          ? engine.setTier(t)
          : undefined))
      }
    }
    engine.status = 'hidden'
    visibility()
    performance.mark('heph:input')
    log(`running, caps=${gpu.caps.mode}, tier=${gpu.tier}, adapter ${gpu.caps.adapter.vendor}/${gpu.caps.adapter.architecture}, ${engine.schedule}`)
    engine.invalidate()
  }
  // A property read, so TypeScript does not keep the narrowing from before an await.
  function disposed(): boolean {
    return engine.status === 'disposed'
  }
  async function recover(message: string): Promise<void> {
    stop('lost', message)
    try {
      await start()
    }
    catch (error) {
      stop('error', `GPU device lost and could not be restored: ${error}`)
    }
  }

  try {
    await graph.use(passes)
    await start()
  }
  catch (error) {
    stop('error', String(error))
  }
  return engine
}
