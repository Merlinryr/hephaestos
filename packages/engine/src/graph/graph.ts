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
import { allocate, textureSize } from './pool'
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
  return [
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
  ]
}

export function createGraph(onFrame: (t: Timing) => void) {
  let passes: Pass[] = []
  const disabled = new Set<string>()
  let plan: Plan | undefined
  let dev: { gpu: Gpu, profiler: Profiler, buffer: GPUBuffer, group: GPUBindGroup } | undefined
  let pool: ReturnType<typeof allocate<GPUTexture, GPUBuffer>> | undefined
  let ctx: PassContext | undefined
  let canvas: GPUTexture | undefined
  let render: Size = [1, 1]
  let output: Size = [1, 1]
  let frame = 0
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
  function allocateAll(): void {
    if (!dev || !plan)
      return
    const { gpu, group } = dev
    pool?.slots.flat().forEach(o => o.destroy())
    const p = pool = allocate(plan, render, output, {
      texture: (name, d, size) => texture(gpu, name, {
        size: [...size],
        format: d.format,
        usage: d.usage,
      }),
      buffer: (name, d) => buffer(gpu, name, d.size, d.usage),
    })
    ctx = {
      gpu,
      caps: gpu.caps,
      frame: group,
      renderSize: render,
      outputSize: output,
      read: n => n === CANVAS
        ? canvas!
        : p.read(n, frame),
      write: n => n === CANVAS
        ? canvas!
        : p.write(n, frame),
      buffer: n => p.buffer(n),
    }
    plan.order.forEach(pass => pass.setup?.(ctx!))
  }

  function recompile(): void {
    if (!dev)
      return
    const t0 = performance.now()
    plan = compile(passes, disabled)
    dev.profiler.reset(plan.order.map(p => p.name))
    allocateAll()
    log(`graph: ${plan.order.length} passes, ${plan.culled.length} culled, ${(performance.now() - t0).toFixed(2)} ms`)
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
        await Promise.all(passes.map(p => p.restore?.(dev!.gpu)))
      recompile()
    },
    /** Boot, device loss and tier change: device objects of the graph and of every pass. */
    async restore(gpu: Gpu): Promise<void> {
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
      dev?.buffer.destroy()
      pool = undefined
      dev = {
        gpu,
        profiler: createProfiler(gpu, onFrame),
        buffer: frameBuffer,
        group,
      }
      await Promise.all(passes.map(p => p.restore?.(gpu)))
      recompile()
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
      allocateAll()
    },
    record(encoder: GPUCommandEncoder, target: GPUTexture): void {
      const { gpu, profiler } = required(dev)
      const order = required(plan).order
      canvas = target
      Object.assign(uniforms, {
        frame,
        renderSize: [...render],
        outputSize: [...output],
      })
      writeFrameUniforms(data, uniforms)
      gpu.device.queue.writeBuffer(dev!.buffer, 0, data)
      profiler.begin()
      order.forEach((pass, i) => {
        profiler.mark(encoder, i)
        const t0 = performance.now()
        pass.record(encoder, ctx!)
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
      const { order, culled, resources, slots } = required(plan)
      const bytes = required(pool).bytes
      const names = Object.keys(resources)
      return {
        renderSize: [...render],
        outputSize: [...output],
        passes: order.map(({ name, kind, reads, writes }) => ({ name, kind, reads, writes })),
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
