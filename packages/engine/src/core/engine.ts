import type { Caps } from '../gpu/device'
import { label } from '../gpu/conventions'
import { requestDevice } from '../gpu/device'
import { instantiateWasm } from '../wasm/loader'
import { log } from './log'

export type Status = 'booting' | 'running' | 'paused' | 'lost' | 'error'

export interface EngineOptions {
  caps?: Caps
  clear?: GPUColor
}

export interface Engine {
  status: Status
  reason: string
  version: number
  canvas: HTMLCanvasElement
  device: GPUDevice | undefined
  render: () => void
  pause: () => void
  resume: () => void
}

export async function createEngine(canvas: HTMLCanvasElement, { caps = 'full', clear = [0, 0, 0, 1] }: EngineOptions = {}): Promise<Engine> {
  let raf = 0
  let draw = (): void => {}
  const loop = (): void => {
    draw()
    raf = requestAnimationFrame(loop)
  }
  const engine: Engine = {
    status: 'booting',
    reason: '',
    version: 0,
    canvas,
    device: undefined,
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
  }
  const fail = (status: 'lost' | 'error', reason: string): void => {
    cancelAnimationFrame(raf)
    draw = () => {}
    Object.assign(engine, { status, reason })
    log(`${status}: ${reason}`)
  }

  try {
    const [device, wasm] = await Promise.all([
      requestDevice(caps),
      instantiateWasm(),
    ])
    engine.version = wasm.heph_version()
    const context = canvas.getContext('webgpu')
    if (!device || !context) {
      fail('error', 'webgpu-unsupported')
      return engine
    }
    engine.device = device
    void device.lost.then(info => fail('lost', info.message))
    context.configure({
      device,
      format: navigator.gpu.getPreferredCanvasFormat(),
      alphaMode: 'opaque',
    })
    draw = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio))
      const h = Math.max(1, Math.round(canvas.clientHeight * devicePixelRatio))
      if (canvas.width !== w || canvas.height !== h)
        Object.assign(canvas, { width: w, height: h })
      const encoder = device.createCommandEncoder({
        label: label('frame', 'encoder'),
      })
      encoder.beginRenderPass({
        label: label('clear', 'pass'),
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            clearValue: clear,
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      }).end()
      device.queue.submit([
        encoder.finish(),
      ])
    }
    engine.status = 'running'
    log(`running, caps=${caps}, adapter ${device.adapterInfo.vendor}/${device.adapterInfo.architecture}, wasm v${engine.version}`)
    loop()
  }
  catch (error) {
    fail('error', String(error))
  }
  return engine
}
