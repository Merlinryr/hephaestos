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
import { TIER_MAX_PIXELS, TIER_MIN_SCALE } from '../gpu/tier'
import { createGraph } from '../graph'
import { instantiateWasm } from '../wasm/loader'
import { cameraUniforms, defaultCamera } from './camera'
import { createClock } from './clock'
import { createDrs } from './drs'
import { createInput } from './input'
import { log } from './log'

/** `paused` stops the render loop (benchmarks drive frames themselves); the simulation clock has its own status. */
export type Status = 'booting' | 'running' | 'paused' | 'lost' | 'error'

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
}

export interface Engine {
  status: Status
  reason: string
  version: number
  canvas: HTMLCanvasElement
  gpu: Gpu | undefined
  clock: Clock
  graph: Graph
  input: InputSource
  renderScale: number
  /** The active camera: plain data, written into the frame uniforms every frame. */
  camera: Camera
  scene: SceneGpu | undefined
  /** Records and submits one frame without advancing the clock. */
  render: () => void
  /** Exactly n fixed steps from a paused clock, then one frame. */
  step: (n: number) => void
  /** Deterministic start state: clock at step 0 and paused, graph at frame 0 with zeroed resources. */
  reset: () => void
  use: (passes: Pass[]) => Promise<void>
  pause: () => void
  resume: () => void
  setTier: (tier: Tier) => Promise<void>
}

export async function createEngine(canvas: HTMLCanvasElement, { clear = [0, 0, 0, 1], passes = [], onStop, update, renderScale, camera = defaultCamera(), scene, ...opts }: EngineOptions = {}): Promise<Engine> {
  let raf = 0
  let draw = (_t0: number): void => {}
  const input = createInput(canvas)
  const clock = createClock((dt) => {
    update?.(dt, input.state)
    input.consume()
  })
  const drs = createDrs(TIER_MIN_SCALE.low)
  const graph = createGraph(({ cpuMs, gpuMs }) => {
    if (renderScale === undefined && clock.status === 'running' && drs.sample(cpuMs + gpuMs))
      log(`render scale ${drs.scale}`)
  })
  const loop = (now: number): void => {
    const t0 = performance.now()
    input.sample()
    clock.tick(now)
    draw(t0)
    raf = requestAnimationFrame(loop)
  }
  const size = watchCanvas(canvas)
  const engine: Engine = {
    status: 'booting',
    reason: '',
    version: 0,
    canvas,
    gpu: undefined,
    clock,
    graph,
    input,
    renderScale: 1,
    camera,
    scene,
    render: () => draw(performance.now()),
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
      if (engine.status !== 'running')
        return
      cancelAnimationFrame(raf)
      engine.status = 'paused'
    },
    resume() {
      if (engine.status !== 'paused')
        return
      engine.status = 'running'
      raf = requestAnimationFrame(loop)
    },
    async setTier(tier) {
      if (!engine.gpu)
        throw new Error(`engine is ${engine.status}`)
      engine.gpu.tier = tier
      Object.assign(drs, { min: TIER_MIN_SCALE[tier], scale: 1 })
      await graph.restore(engine.gpu)
      log(`tier ${tier}`)
    },
  }
  const stop = (status: 'lost' | 'error', reason: string): void => {
    cancelAnimationFrame(raf)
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
    const gpu = await createGpu(canvas, {
      ...opts,
      ...(engine.gpu && { tier: engine.gpu.tier }),
    })
    if (!gpu && engine.status === 'booting')
      return stop('error', 'webgpu-unsupported')
    if (!gpu)
      throw new Error('no WebGPU adapter')
    engine.gpu = gpu
    drs.min = TIER_MIN_SCALE[gpu.tier]
    void gpu.device.lost.then(info => engine.gpu === gpu && void recover(info.message))
    engine.scene?.restore(gpu)
    await graph.restore(gpu)
    draw = frame(gpu)
    engine.status = 'running'
    log(`running, caps=${gpu.caps.mode}, tier=${gpu.tier}, adapter ${gpu.caps.adapter.vendor}/${gpu.caps.adapter.architecture}, wasm v${engine.version}`)
    raf = requestAnimationFrame(loop)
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
    engine.version = (await instantiateWasm()).heph_version()
    await graph.use(passes)
    await start()
  }
  catch (error) {
    stop('error', String(error))
  }
  return engine
}
