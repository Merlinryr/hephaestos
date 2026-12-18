import type { Camera, EntityJson, FrameUniforms, Lighting, Pass, WallDesc } from '@heph/engine'
import type { Sun } from '@heph/engine/debug'
import { brickMeshes, cameraUniforms, chamferedBrick, createDeferred, createEngine, createGeometryCulling, createGeometryViews, createJobs, createSceneGpu, defaultCamera, HDR_FORMAT, isTier, loadEntities, packColor, parseGlb, readCulling, registerShaders, resolveCamera, Scene, spawnBricks, wallInput } from '@heph/engine'
import grade from '../../../packages/engine/shaders/post/grade.wgsl?raw'
import { notice } from './components/atoms/notice'

/** apps/playground/scenes/<name>.json: the frame (passes), the camera, the sun and the entities. */
interface SceneFile {
  clear: [number, number, number, number]
  passes?: (keyof typeof PASSES)[]
  camera?: Partial<Camera>
  sun?: Sun
  lighting?: Lighting
  showcase?: 'cottage' | 'materials' | 'thin' | 'cornell'
  seed?: number
  entities?: EntityJson[]
  glb?: { asset: string, materials: Record<string, string | number> }
  brick?: [number, number, number]
  /** Procedural generation jobs run at load in workers (M06 R10). */
  procgen?: { job: 'bricks', args: WallDesc }[]
}

const params = new URLSearchParams(location.search)
const scenes = import.meta.glob<SceneFile>('../scenes/*.json', { import: 'default' })
const name = params.get('scene') ?? 'clear'
const file = await scenes[`../scenes/${name}.json`]?.()
const lighting: Lighting = { ...file?.lighting }
if (params.has('ao'))
  lighting.ao = params.get('ao') !== '0'
if (params.has('gi'))
  lighting.gi = params.get('gi') !== '0'
if (['rc', 'probes'].includes(params.get('gi') ?? '')) {
  lighting.worldGI = params.get('gi') === 'rc'
    ? 'rc'
    : 'probes'
  lighting.gi = false
  lighting.ao ??= true
}
if (params.has('hour'))
  lighting.hour = Number(params.get('hour'))
if (params.has('shadow'))
  lighting.shadows = params.get('shadow') !== '0'
if (params.has('contact'))
  lighting.contact = params.get('contact') !== '0'
if (params.has('mask'))
  lighting.receiverMask = params.get('mask') !== '0'
if (params.has('taa'))
  lighting.taa = params.get('taa') !== '0'
if (params.get('tier') === 'high')
  lighting.cascades = 4
if (params.get('tier') === 'low') {
  lighting.cascades = 2
  lighting.resolution = 512
}
const world = createSceneGpu(new Scene())
let toolkit: ReturnType<typeof createDebugToolkit> | undefined
// The engine's camera once it exists (test passes read it while recording).
let camera = defaultCamera
// The debug module is its own lazy chunk: production engine code never contains it (M05 V6).
const { createBasicDraw, createBasicPost, createBasicTrail, createCpuLines, createDebugSolids, createGbufferView, createGpuLines, createLoad, createNoop, createSamplePass, createSmokeBlit, createSmokeFill, createTrailPost, createDebugToolkit, addPrimitives } = await import('@heph/engine/debug')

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
  // post/ shaders are registered by createDeferred only; this pass runs without it.
  'post.grade': () => {
    registerShaders({ '../../shaders/post/grade.wgsl': grade })
    return createSamplePass({
      name: 'post.grade',
      shader: 'post/grade.wgsl',
      vertex: 'fullscreen',
      fragment: 'grade',
      sources: ['hdr'],
      target: 'hdr',
      format: HDR_FORMAT,
    })
  },
  'debug.load': () => createLoad(+(params.get('load') ?? 330)),
  'debug.solids': () => createDebugSolids(world, file?.sun),
  'geometry.cull': () => createGeometryCulling(world),
  'deferred': () => createDeferred(world, lighting),
  'debug.deferred': () => createGbufferView('lit', file?.sun),
  // Tests (M06 R13): two extra views, the camera and the camera turned around, culled and drawn at render size.
  'geometry.views-test': (): Pass[] => [
    {
      name: 'test.views',
      kind: 'compute',
      reads: [],
      writes: ['test.views'],
      resources: {
        'test.views': { size: 128, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST },
      },
      record(_, ctx) {
        const c = camera()
        const back = resolveCamera({
          ...c,
          target: c.target.map((t, i) => 2 * c.position[i]! - t) as Camera['target'],
        })
        const [w, h] = ctx.renderSize
        const m = [c, back].flatMap((v) => {
          const u = {} as FrameUniforms
          cameraUniforms(v, w / h, u)
          return [...u.viewProj]
        })
        ctx.gpu.device.queue.writeBuffer(ctx.buffer('test.views'), 0, Float32Array.from(m))
      },
    },
    {
      ...createGeometryViews(world, {
        name: 'geometry.views',
        views: 'test.views',
        count: 2,
        depth: 'views.depth',
        size: [301, 173],
      }),
      keep: true,
    },
  ],
  // Tests: the solids' depth beside the geometry's, as an exact reference (M06). Kept: nothing reads it.
  'debug.solids-ref': () => ({
    ...createDebugSolids(world, file?.sun, 'lit', undefined, 'solids.depth'),
    name: 'debug.solids-ref',
    keep: true,
  }),
  'bench.gpu-lines': () => createGpuLines(100_000),
  'bench.cpu-lines': () => createCpuLines(10_000, () => toolkit?.draw),
  'noop×20': () => Array.from({ length: 20 }, (_, i) => createNoop(i)),
} satisfies Record<string, () => Pass | Pass[]>

// Until M07 materials, a brick's material index picks a packed debug colour.
const BRICK_COLORS = [
  '#9c4a32',
  '#b0583a',
  '#86402e',
  '#a8644a',
  '#7a3a2a',
  '#c07050',
].map(packColor)

// Architecture §1.
const UNSUPPORTED = 'Hephaestos needs WebGPU: Chrome or Edge 113+ (Android 12+ from 121), Safari 26, or Firefox 141+ on Windows / 145+ on Apple-silicon macOS.'

const tier = params.get('tier')
const canvas = document.querySelector('canvas')!

if (!file) {
  notice(`Unknown scene "${name}".`)
}
else {
  addPrimitives(world.meshes)
  if (file.showcase) {
    const { showcase } = await import('./showcase')
    const result = showcase(world, file.showcase)
    file.entities = result.entities
    file.procgen = result.walls.map(args => ({ job: 'bricks', args }))
  }
  if (file.brick) {
    const lod = params.get('brickLod')
    const threshold = lod === '0'
      ? 0
      : lod === '1'
        ? 2
        : undefined
    world.meshes.add(chamferedBrick(file.brick, threshold), 'brick')
  }
  if (file.glb) {
    const assets = import.meta.glob('../../../tests/assets/*.glb', { query: '?url', import: 'default' })
    const { asset, materials } = file.glb
    const url = await assets[`../../../tests/assets/${asset}`]?.()
    if (typeof url !== 'string')
      throw new TypeError(`Unknown GLB asset ${asset}`)
    const parts = parseGlb(await (await fetch(url)).arrayBuffer(), (key = 'default') => {
      if (!Object.hasOwn(materials, key))
        throw new Error(`Unknown GLB material ${key}`)
      return packColor(materials[key])
    })
    loadEntities(world.scene, parts.map(({ geometry, mesh, primitive, material }) => ({
      mesh: world.meshes.add(geometry, `${asset}/${mesh}/${primitive}`),
      material,
    })))
  }
  loadEntities(world.scene, file.entities ?? [], world.meshes.names)
  if (file.procgen?.length) {
    const jobs = createJobs()
    const outputs = await Promise.all(file.procgen.map(p => jobs.run('procgen_bricks', wallInput(p.args))))
    jobs.terminate()
    outputs.forEach((out, i) => spawnBricks(world.scene, out, brickMeshes(world.meshes, file.procgen![i]!.args.brick), BRICK_COLORS))
  }
  // `?passes=a,b` replaces the scene's list (tests).
  const defaults = lighting.worldGI && file.passes?.includes('debug.deferred')
    ? ['geometry.cull', 'deferred']
    : file.passes
  const list = (params.get('passes')?.split(',') ?? defaults ?? []) as (keyof typeof PASSES)[]
  const passes = list.flatMap(p => PASSES[p]())
  // Scenes with a 3D world get the debug toolkit in dev: grid, view modes, and camera, scene and capture on __heph.
  toolkit = import.meta.env.DEV && file.entities
    ? createDebugToolkit(world, passes)
    : undefined
  const engine = await createEngine(canvas, {
    caps: params.get('caps') === 'min'
      ? 'min'
      : 'full',
    ...(isTier(tier) && { tier }),
    ...(params.has('scale')
      ? {
          renderScale: Math.min(1, Math.max(0.25, Number(params.get('scale')) || 1)),
        }
      : {}),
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
  camera = () => engine.camera
  if (import.meta.env.DEV) {
    const agent = await import('@heph/engine/agent')
    const { createStats } = await import('@heph/engine/debug')
    const { hud } = await import('./components/organisms/hud')
    agent.installAgentApi(engine)
    agent.registerAgentApi('hour', (hour: number) => {
      lighting.hour = hour
    })
    agent.registerAgentApi('taa', (on: boolean) => {
      lighting.taa = on
    })
    agent.registerAgentApi('culling', readCulling)
    const debug = toolkit?.attach(engine)
    hud({
      engine,
      world,
      debug,
      lighting: list.includes('deferred')
        ? lighting
        : undefined,
      scenes,
      scene: name,
      stats: debug?.stats ?? createStats(engine, world),
    })
  }
}
