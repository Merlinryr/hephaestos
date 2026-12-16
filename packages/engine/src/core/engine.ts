import type { Gpu, GpuOptions } from '../gpu/device'
import type { Tier } from '../gpu/tier'
import { fitPixels, watchCanvas } from '../gpu/canvas'
import { label } from '../gpu/conventions'
import { createGpu } from '../gpu/device'
import { TIER_MAX_PIXELS } from '../gpu/tier'
import { instantiateWasm } from '../wasm/loader'
import { log } from './log'

export type Status = 'booting' | 'running' | 'paused' | 'lost' | 'error'

/** A unit of GPU work. `restore` (re)creates its GPU objects: at boot, after device loss and on tier change. */
export interface EngineModule {
  restore: (gpu: Gpu) => Promise<void>
  encode: (encoder: GPUCommandEncoder, target: GPUTextureView) => void
}

export interface EngineOptions extends GpuOptions {
  /** Called on every move to 'lost' or 'error', at boot or later. */
  onStop?: (status: 'lost' | 'error', reason: string) => void
  clear?: GPUColor
  modules?: EngineModule[]
}

export interface Engine {
  status: Status
  reason: string
  version: number
  canvas: HTMLCanvasElement
  gpu: Gpu | undefined
  render: () => void
  pause: () => void
  resume: () => void
  setTier: (tier: Tier) => Promise<void>
}

export async function createEngine(canvas: HTMLCanvasElement, { clear = [0, 0, 0, 1], modules = [], onStop, ...opts }: EngineOptions = {}): Promise<Engine> {
  let raf = 0
  let draw = (): void => {}
  const loop = (): void => {
    draw()
    raf = requestAnimationFrame(loop)
  }
  const size = watchCanvas(canvas)
  const restore = (gpu: Gpu): Promise<unknown> => Promise.all(modules.map(m => m.restore(gpu)))
  const engine: Engine = {
    status: 'booting',
    reason: '',
    version: 0,
    canvas,
    gpu: undefined,
    render: () => draw(),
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
      loop()
    },
    async setTier(tier) {
      if (!engine.gpu)
        throw new Error(`engine is ${engine.status}`)
      engine.gpu.tier = tier
      await restore(engine.gpu)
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

  const frame = (gpu: Gpu) => (): void => {
    const { device, context } = gpu
    const [w, h] = fitPixels(size(), TIER_MAX_PIXELS[gpu.tier])
    if (canvas.width !== w || canvas.height !== h)
      Object.assign(canvas, { width: w, height: h })
    if (import.meta.env.DEV)
      device.pushErrorScope('validation')
    const encoder = device.createCommandEncoder({
      label: label('frame', 'encoder'),
    })
    const view = context.getCurrentTexture().createView()
    encoder.beginRenderPass({
      label: label('clear', 'pass'),
      colorAttachments: [
        {
          view,
          clearValue: clear,
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    }).end()
    for (const m of modules)
      m.encode(encoder, view)
    device.queue.submit([
      encoder.finish(),
    ])
    if (import.meta.env.DEV)
      void device.popErrorScope().then(e => e && log(`frame: ${e.message}`))
  }

  // Boot, and the single retry after a device loss: a new adapter, device and context config, then every module's restore().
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
    void gpu.device.lost.then(info => engine.gpu === gpu && void recover(info.message))
    await restore(gpu)
    draw = frame(gpu)
    engine.status = 'running'
    log(`running, caps=${gpu.caps.mode}, tier=${gpu.tier}, adapter ${gpu.caps.adapter.vendor}/${gpu.caps.adapter.architecture}, wasm v${engine.version}`)
    loop()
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
    await start()
  }
  catch (error) {
    stop('error', String(error))
  }
  return engine
}
