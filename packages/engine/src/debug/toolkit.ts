import type { Camera } from '../core/camera'
import type { Engine } from '../core/engine'
import type { Pass } from '../graph'
import type { MeshData } from '../render/geometry/arena'
import type { SceneGpu } from '../scene/gpu'
import type { EntityJson } from '../scene/json'
import type { SpawnDesc } from '../scene/scene'
import type { Handle } from '../scene/store'
import type { Pixels } from './readback'
import { registerAgentApi, registerAgentState, registerCapture } from '../core/agent'
import { defaultCamera, resolveCamera } from '../core/camera'
import { CANVAS } from '../graph'
import { loadEntities, saveEntities } from '../scene/json'
import { NONE } from '../scene/store'
import { createCameraControls } from './controls'
import { createCulledBounds } from './culled-bounds'
import { cpuLinesPass, createDebugDraw } from './draw'
import { createGizmo } from './gizmo'
import { createGrid } from './grid'
import { createPicker } from './pick'
import { copyBuffer, copyTexture, toPng, toValues } from './readback'
import { createDebugSolids } from './solids'
import { createStats } from './stats'
import { createPresent, culls, VIEW_MODES } from './views'
import { createWireframe } from './wireframe'

export interface SceneSnapshot { camera?: Partial<Camera>, entities: EntityJson[] }

/**
 * Dev tooling around an app's frame: view modes and overlays go before its display pass (the canvas writer).
 * Create it before the engine and boot with `frame()`; `attach(engine)` after installAgentApi adds view, camera,
 * scene and texture capture to `__heph`.
 */
export function createDebugToolkit(world: SceneGpu, base: Pass[]) {
  // text3d faces the engine camera once attached.
  let camera = defaultCamera
  const draw = createDebugDraw(() => camera())
  const display = base.filter(p => p.writes.includes(CANVAS))
  const content = base.filter(p => !display.includes(p))
  let selection: Handle = NONE
  let gizmo: ReturnType<typeof createGizmo> | undefined
  const overlays = [
    ...(content.some(p => p.name === 'lighting.deferred')
      ? []
      : [
          createGrid(),
        ]),
    createDebugSolids(world, undefined, 'outline', () => selection),
    cpuLinesPass('debug.gizmo', () => gizmo?.draw()),
    draw.pass,
  ]
  const present = createPresent()
  const wire = createWireframe(world, 'overlay', culls(content))
  const bounds = createCulledBounds(world)
  let boundsOverlay = false
  let wireOverlay = false
  const views = new Map<string, Pass[]>()
  let view = 'lit'

  const frame = (extra: Pass[] = []): Pass[] => {
    if (!views.has(view))
      views.set(view, VIEW_MODES[view]!(world, content))
    return [
      ...content.filter(p => p.name !== 'post.taa'),
      ...views.get(view)!,
      ...(wireOverlay && view !== 'wireframe'
        ? [wire]
        : []),
      ...(boundsOverlay
        ? [bounds]
        : []),
      ...overlays,
      ...(view === 'lit'
        ? [
            ...content.filter(p => p.name === 'post.taa'),
            ...display,
          ]
        : [present]),
      ...extra,
    ]
  }

  const attach = (engine: Engine) => {
    camera = () => engine.camera
    const setView = async (mode: string): Promise<void> => {
      if (!VIEW_MODES[mode])
        throw new Error(`unknown view ${mode}, expected ${Object.keys(VIEW_MODES).join(' | ')}`)
      view = mode
      await engine.use(frame())
    }

    // One frame with an extra pass that reads the texture last (so no alias reuses it) and copies it out.
    const grab = async (name: string, mip = 0, layer = 0): Promise<Pixels> => {
      let read: (() => Promise<Pixels>) | undefined
      const running = engine.status === 'running'
      engine.pause()
      try {
        await engine.use(frame([
          {
            name: 'debug.capture',
            kind: 'render',
            reads: [name],
            writes: [CANVAS],
            record: (encoder, ctx) => {
              const r: GPUTexture | GPUBuffer = ctx.read(name)
              read = r instanceof GPUBuffer
                ? copyBuffer(ctx.gpu, encoder, r)
                : copyTexture(ctx.gpu, encoder, r, mip, [0, 0, layer])
            },
          },
        ]))
        engine.render()
        if (!read)
          throw new Error(`capture: ${name} was not recorded`)
        return await read()
      }
      finally {
        await engine.use(frame())
        if (running)
          engine.resume()
      }
    }

    const scene = world.scene
    const load = ({ camera, entities }: SceneSnapshot): void => {
      if (camera) {
        engine.camera = resolveCamera({
          ...engine.camera,
          ...camera,
        })
      }
      // One undo step; despawning the roots takes their children with them.
      scene.group(() => {
        scene.query().filter(h => scene.get(h)!.parent === undefined).forEach(h => scene.despawn(h))
        loadEntities(scene, entities, world.meshes.names)
      })
    }

    registerAgentApi('view', async (mode?: string) => {
      if (mode !== undefined)
        await setView(mode)
      return view
    })
    registerAgentApi('camera', {
      get: () => structuredClone(engine.camera),
      set: (json: Partial<Camera>) => structuredClone(engine.camera = resolveCamera({
        ...engine.camera,
        ...json,
      })),
    })
    const save = (): SceneSnapshot => ({
      camera: structuredClone(engine.camera),
      entities: saveEntities(scene, world.meshes.names),
    })
    registerAgentApi('scene', {
      load,
      save,
      undo: () => scene.undo(),
      redo: () => scene.redo(),
      query: (mask = 0) => scene.query(mask),
      setTransform: (h: Handle, t: Parameters<typeof scene.setTransform>[1]) => scene.setTransform(h, t),
      get: (h: Handle) => scene.valid(h)
        ? scene.get(h)
        : undefined,
      spawn: (desc: SpawnDesc) => scene.spawn(desc),
      /** Returns the mesh id for `spawn`. */
      addMesh: (mesh: MeshData) => world.meshes.add(mesh),
    })
    /** No handle (or an invalid one) clears the selection. */
    const select = (h: Handle = NONE): Handle => selection = scene.valid(h)
      ? h
      : NONE
    registerAgentApi('select', select)
    const wireframe = async (on?: boolean): Promise<boolean> => {
      if (on !== undefined && on !== wireOverlay) {
        wireOverlay = on
        await engine.use(frame())
      }
      return wireOverlay
    }
    registerAgentApi('wireframe', wireframe)
    // M06 R9: the bounds of instances the culling rejected, as GPU debug lines.
    const showBounds = async (on?: boolean): Promise<boolean> => {
      if (on !== undefined && on !== boundsOverlay) {
        boundsOverlay = on
        await engine.use(frame())
      }
      return boundsOverlay
    }
    registerAgentApi('bounds', showBounds)
    const { line, box, sphere, axes, text3d, frustum } = draw
    registerAgentApi('draw', {
      line,
      box,
      sphere,
      axes,
      text3d,
      frustum,
    })
    registerAgentState('view', () => view)
    registerAgentState('selection', () => scene.valid(selection)
      ? selection
      : NONE)
    registerCapture(async name => toPng(await grab(name)))
    // Raw texel channels of one mip and array layer (depth, HZB, G-buffer, view depth), for exact checks.
    registerAgentApi('read', async (name: string, mip = 0, layer = 0) => {
      const px = await grab(name, mip, layer)
      return {
        width: px.width,
        height: px.height,
        format: px.format,
        values: toValues(px),
      }
    })

    // R7: a click without a drag picks the instance under the cursor; F focuses it, Escape clears it.
    const pick = createPicker(world)
    const g = gizmo = createGizmo(engine, world, draw, () => selection)
    registerAgentApi('gizmo', {
      get: () => g.get(),
      set: (s: Partial<typeof g.state>) => {
        Object.assign(g.state, s)
        return g.get()
      },
    })
    const controls = createCameraControls(engine, e => g.down(e))
    let press: [number, number] | undefined
    engine.canvas.addEventListener('pointerdown', (e) => {
      press = e.button === 0 && !g.dragging
        ? [e.offsetX, e.offsetY]
        : undefined
    })
    /** The handle under a canvas point in CSS pixels, NONE for the background. */
    const pickAt = async (x: number, y: number): Promise<Handle> => {
      const { canvas, gpu } = engine
      if (!gpu)
        return NONE
      const k = canvas.width / canvas.clientWidth
      return pick(gpu, engine.graph.uniforms.viewProj, x * k, y * k, canvas.width, canvas.height)
    }
    registerAgentApi('pick', pickAt)
    engine.canvas.addEventListener('pointerup', async (e) => {
      if (press && Math.hypot(e.offsetX - press[0], e.offsetY - press[1]) <= 4)
        select(await pickAt(e.offsetX, e.offsetY))
    })
    const focus = (h = selection): void => {
      if (!scene.valid(h))
        return
      const w = scene.get(h)!.world
      controls.focus([w[3]!, w[7]!, w[11]!], Math.max(2, Math.hypot(w[0]!, w[4]!, w[8]!) * 4))
    }
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape')
        select(NONE)
      if (e.code === 'KeyF')
        focus()
    })

    const stats = createStats(engine, world)
    registerAgentApi('stats', stats)
    // For the app's overlay (R10).
    return {
      stats,
      views: () => Object.keys(VIEW_MODES),
      get view() {
        return view
      },
      setView,
      gizmo: g.state,
      passes: () => engine.graph.passes.map(p => p.name),
      disabled: () => engine.graph.dump().disabled,
      toggle: (name: string) => engine.graph.toggle(name),
      engine,
      world,
      select,
      selected: () => scene.valid(selection)
        ? selection
        : NONE,
      focus,
      grab,
      wireframe,
      bounds: showBounds,
      load,
      save,
      controls,
    }
  }

  return { frame, attach, draw }
}

export type DebugApi = ReturnType<ReturnType<typeof createDebugToolkit>['attach']>
