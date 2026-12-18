// M24 host example: plain TypeScript, no world renderer, no debug module, no WASM.
import type { Engine, EngineOptions } from '@heph/engine'
import { createEngine, createSamplePass, defaultCamera, registerShaders } from '@heph/engine'
import orb from './web/orb.wgsl?raw'

registerShaders({ '../../shaders/web/orb.wgsl': orb })

async function mount(figure: HTMLElement, opts: EngineOptions = {}): Promise<Engine> {
  const engine = await createEngine(figure.querySelector('canvas')!, {
    alphaMode: 'premultiplied',
    clear: [0, 0, 0, 0],
    calibrate: 'idle',
    passes: [
      createSamplePass({
        name: 'web.orb',
        shader: 'web/orb.wgsl',
        vertex: 'fullscreen',
        fragment: 'orb',
        sources: [],
      }),
    ],
    onStop: status => figure.dataset.status = status,
    ...opts,
  })
  figure.dataset.status = engine.status
  return engine
}

const orbFigure = document.getElementById('orb')!
const clickFigure = document.getElementById('click')!
const orbCamera = defaultCamera()
const clickCamera = {
  ...defaultCamera(),
  position: [0, 0, 2] as [number, number, number],
}
const engines = await Promise.all([
  mount(orbFigure, {
    camera: orbCamera,
    update: (_, { pointer }) => {
      const c = orbFigure.querySelector('canvas')!
      orbCamera.position[0] = 2 * pointer.x / c.width - 1
      orbCamera.position[1] = 1 - 2 * pointer.y / c.height
    },
  }),
  mount(clickFigure, { schedule: 'on-demand', camera: clickCamera }),
])
clickFigure.addEventListener('click', () => {
  clickCamera.position[2] += 1.3
  engines[1]!.invalidate()
})

// Tests (M24 V2–V3): mount and dispose more canvases on this page.
Object.assign(globalThis, {
  __web: { engines, mount },
})
