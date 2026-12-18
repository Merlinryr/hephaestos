import type { Gpu } from '../gpu/device'
import type { FrameUniforms } from '../wasm/layout.gen'
import type { Plan } from './compile'
import type { Pass, PassContext, Size } from './pass'
import type { Profiler, Timing } from './profiler'
import { log } from '../core/log'
import { label } from '../gpu/conventions'
import { buffer, texture } from '../gpu/resources'
import { memo } from '../utils/memo'
import { FrameUniformsLayout, writeFrameUniforms } from '../wasm/layout.gen'
import { compile, isTexture, lifetime } from './compile'
import { CANVAS } from './pass'
import { allocate, mipCount, retainOnResize, textureSize } from './pool'
import { createProfiler } from './profiler'

const layouts = new WeakMap<GPUDevice, Map<string, GPUBindGroupLayout>>()

/** Group 0 layout (FrameUniforms), shared by every pass pipeline. */
export function frameLayout({ device }: Gpu): GPUBindGroupLayout {
  return memo(layouts, device, 'frame', () => device.createBindGroupLayout({
    label: label('graph', 'frame'),
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE,
        buffer: { type: 'uniform' },
      },
    ],
  }))
}

function identity(): FrameUniforms['view'] {
  return Array.from({ length: 16 }, (_, i) => +(i % 5 === 0)) as FrameUniforms['view']
}

export function createGraph(onFrame: (t: Timing) => void) {
  let passes: Pass[] = []
  let active: Pass[] = []
  const disabled = new Set<string>()
  let plan: Plan | undefined
  let dev: { gpu: Gpu, profiler: Profiler, buffer: GPUBuffer, group: GPUBindGroup } | undefined
  let pool: ReturnType<typeof allocate<GPUTexture, GPUBuffer>> | undefined
  let ctxs = new Map<Pass, PassContext>()
  // Passes touching a history resource re-run setup every frame: their bindings swap with the parity.
  let perFrame: Pass[] = []
  let canvas: GPUTexture | undefined
  let render: Size = [1, 1]
  let output: Size = [1, 1]
  let frame = 0
  let previousJitter: FrameUniforms['jitter'] = [0, 0]
  let stillFrames = 0
  const data = new DataView(new ArrayBuffer(FrameUniformsLayout.size))
  const uniforms: FrameUniforms = {
    view: identity(),
    proj: identity(),
    viewProj: identity(),
    invViewProj: identity(),
    prevViewProj: identity(),
    camPos: [0, 0, 0],
    time: 0,
    frame: 0,
    alpha: 0,
    jitter: [0, 0],
    renderSize: [1, 1],
    outputSize: [1, 1],
  }

  // Resize and render-scale changes land here too: new textures, then every pass rebuilds its bind groups.
  function allocateAll(resizing = false): void {
    stillFrames = 0
    if (!dev || !plan)
      return
    const { gpu, group } = dev
    const previous = pool?.slots
    const slots = plan.slots
    previous?.forEach((objects, i) => {
      if (!resizing || !retainOnResize(slots[i]!))
        objects.forEach(o => o.destroy())
    })
    const p = pool = allocate(plan, render, output, {
      texture: (name, d, size) => texture(gpu, name, {
        size: [...size, d.layers ?? 1],
        mipLevelCount: mipCount(d, size),
        format: d.format,
        // Dev: any graph texture can be captured (__heph.capture).
        usage: import.meta.env.DEV
          ? d.usage | GPUTextureUsage.COPY_SRC
          : d.usage,
      }),
      buffer: (name, d) => buffer(gpu, name, d.size, d.usage),
    }, resizing ? previous : undefined)
    const { access } = plan
    // Each pass resolves names to the versions it reads and writes.
    const at = (pass: Pass, n: string, mode: 'read' | 'write'): string => {
      const a = access[pass.name]![n]
      if (!a)
        throw new Error(`pass ${pass.name} does not declare ${n}`)
      return a[mode]
    }
    ctxs = new Map(plan.order.map(pass => [
      pass,
      {
        gpu,
        caps: gpu.caps,
        frame: group,
        renderSize: render,
        get historySlot() { return frame & 1 },
        get previousJitter() { return previousJitter },
        get stillFrames() { return stillFrames },
        outputSize: output,
        read: n => n === CANVAS
          ? canvas!
          : p.read(at(pass, n, 'read'), frame),
        write: n => n === CANVAS
          ? canvas!
          : p.write(at(pass, n, 'write'), frame),
        buffer: n => p.buffer(at(pass, n, 'read')),
      },
    ]))
    plan.order.forEach(pass => pass.setup?.(ctxs.get(pass)!))
    const history = new Set(Object.keys(plan.resources).filter(n => lifetime(plan!.resources[n]!.decl) === 'history'))
    perFrame = plan.order.filter(pass => pass.setup && [
      ...pass.reads,
      ...pass.writes,
    ].some(n => history.has(n)))
  }

  function recompile(): void {
    if (!dev)
      return
    const t0 = performance.now()
    plan = compile(active, disabled)
    dev.profiler.reset(plan.order.map(p => p.name))
    allocateAll()
    log(`graph: ${plan.order.length} passes, ${plan.culled.length} culled, ${(performance.now() - t0).toFixed(2)} ms`)
  }

  // Frames are skipped while passes rebuild device objects: new layouts must not meet old bind groups.
  async function rebuild(gpu: Gpu): Promise<void> {
    plan = undefined
    active = gpu.tier === 'low'
      ? passes.flatMap(p => p.low === undefined
          ? p
          : p.low ?? [])
      : passes
    await Promise.all(active.map(p => p.restore?.(gpu)))
    recompile()
  }

  const required = <T>(v: T | undefined): T => {
    if (v === undefined)
      throw new Error('graph is not compiled')
    return v
  }

  return {
    /** Camera code writes here; the graph fills sizes and frame, the engine time and alpha. */
    uniforms,
    get passes(): readonly Pass[] {
      return passes
    },
    async use(list: Pass[]): Promise<void> {
      compile(list)
      passes = [...list]
      disabled.clear()
      if (dev)
        await rebuild(dev.gpu)
    },
    /** Boot, device loss and tier change: device objects of the graph and of every pass. */
    async restore(gpu: Gpu): Promise<void> {
      pool?.slots.flat().forEach(o => o.destroy())
      pool = undefined
      if (dev?.gpu.device === gpu.device) {
        dev.gpu = gpu
        return rebuild(gpu)
      }
      const frameBuffer = buffer(gpu, label('graph', 'frame'), FrameUniformsLayout.size, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
      const group = gpu.device.createBindGroup({
        label: label('graph', 'frame'),
        layout: frameLayout(gpu),
        entries: [
          {
            binding: 0,
            resource: { buffer: frameBuffer },
          },
        ],
      })
      dev = {
        gpu,
        profiler: createProfiler(gpu, onFrame),
        buffer: frameBuffer,
        group,
      }
      return rebuild(gpu)
    },
    /** Deterministic start: frame 0 and freshly zeroed resources, history included. */
    reset(): void {
      frame = 0
      allocateAll()
    },
    /** Enables or disables a pass. Returns whether it is now enabled. */
    toggle(name: string): boolean {
      if (!passes.some(p => p.name === name))
        throw new Error(`unknown pass ${name}, expected ${passes.map(p => p.name).join(' | ')}`)
      const on = disabled.has(name)
      if (on)
        disabled.delete(name)
      else
        disabled.add(name)
      recompile()
      return on
    },
    resize(r: Size, o: Size): void {
      if (r[0] === render[0] && r[1] === render[1] && o[0] === output[0] && o[1] === output[1])
        return
      render = r
      output = o
      allocateAll(true)
    },
    record(encoder: GPUCommandEncoder, target: GPUTexture, temporal = false): void {
      if (!dev || !plan)
        return
      const { gpu, profiler } = dev
      const order = plan.order
      canvas = target
      perFrame.forEach(pass => pass.setup!(ctxs.get(pass)!))
      previousJitter = uniforms.jitter
      stillFrames = temporal && uniforms.viewProj.every((v, i) => v === uniforms.prevViewProj[i])
        ? stillFrames + 1
        : 0
      Object.assign(uniforms, {
        frame,
        jitter: temporal && plan.order.some(p => p.name === 'post.taa')
          ? jitter(frame)
          : [0, 0],
        renderSize: [...render],
        outputSize: [...output],
      })
      writeFrameUniforms(data, uniforms)
      gpu.device.queue.writeBuffer(dev.buffer, 0, data)
      profiler.begin()
      order.forEach((pass, i) => {
        profiler.mark(encoder, i)
        const t0 = performance.now()
        pass.record(encoder, ctxs.get(pass)!)
        profiler.cpu(pass.name, performance.now() - t0)
      })
      profiler.mark(encoder, order.length)
      profiler.end(encoder)
    },
    /** After the frame's submit, with its main-thread ms. Swaps history. */
    submitted(cpuMs: number): void {
      dev?.profiler.submitted(cpuMs)
      frame++
    },
    flush: (): Promise<unknown> => dev?.profiler.flush() ?? Promise.resolve(),
    profile: (): Record<string, Timing> => required(dev).profiler.profile(),
    /** The compiled frame as JSON: pass order, culled and disabled passes, resources with their memory and aliasing. */
    dump() {
      const { order, culled, resources, slots, access } = required(plan)
      const bytes = required(pool).bytes
      const names = Object.keys(resources)
      return {
        renderSize: [...render],
        outputSize: [...output],
        // Names resolved to the versions each pass touches (`hdr@1` is the copy a sampling read-modify-write pass renders).
        passes: order.map(({ name, kind, reads, writes }) => ({
          name,
          kind,
          reads: reads.map(n => access[name]![n]?.read ?? n),
          writes: writes.map(n => access[name]![n]?.write ?? n),
        })),
        culled,
        disabled: [...disabled],
        resources: Object.fromEntries(names.map((n) => {
          const { decl, slot } = resources[n]!
          return [
            n,
            {
              lifetime: lifetime(decl),
              ...(isTexture(decl) && {
                format: decl.format,
                size: textureSize(decl, render, output),
              }),
              slot,
              bytes: bytes[slot],
            },
          ]
        })),
        aliases: slots.map((_, i) => names.filter(n => resources[n]!.slot === i)).filter(g => g.length > 1),
        memoryBytes: bytes.reduce((a, b) => a + b, 0),
      }
    },
  }
}

export type Graph = ReturnType<typeof createGraph>
function jitter(frame: number) {
  function radical(base: number) {
    let x = 0
    let weight = 1 / base
    for (let i = frame % 16 + 1; i > 0; i = Math.floor(i / base)) {
      x += i % base * weight
      weight /= base
    }
    return x - 0.5
  }
  return [
    radical(2),
    radical(3),
  ]
}
