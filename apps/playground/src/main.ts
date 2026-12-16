import type { Camera, EntityJson, Pass } from '@heph/engine'
import type { Sun } from '@heph/engine/debug'
import { createEngine, createSceneGpu, defaultCamera, HDR_FORMAT, isTier, loadEntities, resolveCamera, Scene } from '@heph/engine'
import { notice } from './components/atoms/notice'

/** apps/playground/scenes/<name>.json: the frame (passes), the camera, the sun and the entities. */
interface SceneFile {
  clear: [number, number, number, number]
  passes?: (keyof typeof PASSES)[]
  camera?: Partial<Camera>
  sun?: Sun
  seed?: number
  entities?: EntityJson[]
  /** Procedural generation jobs to run at load (M03 job ABI). Parsed, not run until M06 R10 fills `procgen_bricks`. */
  procgen?: { job: string, args?: unknown }[]
}

const params = new URLSearchParams(location.search)
const scenes = import.meta.glob<SceneFile>('../scenes/*.json', { eager: true, import: 'default' })
const name = params.get('scene') ?? 'clear'
const file = scenes[`../scenes/${name}.json`]
const world = createSceneGpu(new Scene())
let toolkit: ReturnType<typeof createDebugToolkit> | undefined
// The debug module is its own lazy chunk: production engine code never contains it (M05 V6).
const { createBasicDraw, createBasicPost, createBasicTrail, createCpuLines, createDebugSolids, createGpuLines, createLoad, createNoop, createSamplePass, createSmokeBlit, createSmokeFill, createTrailPost, createDebugToolkit, MESH } = await import('@heph/engine/debug')

// The app composes its frame (architecture §3b): any subset, in frame order.
const PASSES = {
  'smoke.fill': createSmokeFill,
  'smoke.blit': createSmokeBlit,
  'basic.draw': createBasicDraw,
  'basic.post': createBasicPost,
  'basic.trail': createBasicTrail,
  'trail.post': createTrailPost,
  'debug.vignette': () => createSamplePass({
    name: 'debug.vignette',
    shader: 'debug/vignette.wgsl',
    vertex: 'fullscreen',
    fragment: 'vignette',
    sources: ['hdr'],
    target: 'hdr',
    format: HDR_FORMAT,
  }),
  'debug.load': () => createLoad(+(params.get('load') ?? 330)),
  'debug.solids': () => createDebugSolids(world, file?.sun),
  'bench.gpu-lines': () => createGpuLines(100_000),
  'bench.cpu-lines': () => createCpuLines(10_000, () => toolkit?.draw),
  'noop×20': () => Array.from({ length: 20 }, (_, i) => createNoop(i)),
} satisfies Record<string, () => Pass | Pass[]>

// Architecture §1.
const UNSUPPORTED = 'Hephaestos needs WebGPU: Chrome or Edge 113+ (Android 12+ from 121), Safari 26, or Firefox 141+ on Windows / 145+ on Apple-silicon macOS.'

const tier = params.get('tier')
const canvas = document.querySelector('canvas')!

if (!file) {
  notice(`Unknown scene "${name}".`)
}
else {
  loadEntities(world.scene, file.entities ?? [], MESH)
  const passes = (file.passes ?? []).flatMap(p => PASSES[p]())
  // Scenes with a 3D world get the debug toolkit in dev: grid, view modes, and camera, scene and capture on __heph.
  toolkit = import.meta.env.DEV && file.entities
    ? createDebugToolkit(world, passes)
    : undefined
  const engine = await createEngine(canvas, {
    caps: params.get('caps') === 'min'
      ? 'min'
      : 'full',
    ...(isTier(tier) && { tier }),
    clear: file.clear,
    camera: resolveCamera({
      ...defaultCamera(),
      ...file.camera,
    }),
    scene: world,
    passes: toolkit?.frame() ?? passes,
    onStop: (status, reason) => status === 'error' && notice(reason === 'webgpu-unsupported'
      ? UNSUPPORTED
      : `Engine error: ${reason}`),
  })
  if (import.meta.env.DEV) {
    (await import('@heph/engine/agent')).installAgentApi(engine)
    const debug = toolkit?.attach(engine)
    if (debug)
      (await import('./components/organisms/debug-overlay')).debugOverlay(debug)
  }
}
