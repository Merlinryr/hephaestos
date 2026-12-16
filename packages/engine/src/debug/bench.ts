import type { Pass } from '../graph'
import type { DebugDraw } from './draw'
import { computePipeline, HDR_FORMAT, label, renderPipeline } from '../gpu'
import { frameLayout } from '../graph'
import { cpuLinesPass, DEBUG_LINES, DEBUG_LINES_DECL } from './draw'

/** Synthetic GPU load on `hdr`: `layers` fullscreen overdraws at render size, so its cost follows render scale. Blends to no visible change. */
export function createLoad(layers: number): Pass {
  const name = 'debug.load'
  let pipeline: GPURenderPipeline | undefined
  return {
    name,
    kind: 'render',
    // Writes only: it draws on top of hdr (load + blend), so it needs no sampled copy.
    reads: [],
    writes: ['hdr'],
    async restore(gpu) {
      const keep: GPUBlendComponent = { srcFactor: 'zero', dstFactor: 'one' }
      pipeline = await renderPipeline(gpu, {
        label: label(name, 'pipeline'),
        shader: 'gpu/bench.wgsl',
        layout: gpu.device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
          ],
        }),
        vertex: { entryPoint: 'vs' },
        fragment: {
          entryPoint: 'fs',
          targets: [
            {
              format: HDR_FORMAT,
              blend: { color: keep, alpha: keep },
            },
          ],
        },
      })
    },
    record(encoder, ctx) {
      const pass = encoder.beginRenderPass({
        label: label(name, 'pass'),
        colorAttachments: [
          {
            view: ctx.write('hdr').createView(),
            loadOp: 'load',
            storeOp: 'store',
          },
        ],
      })
      pass.setPipeline(pipeline!)
      pass.setBindGroup(0, ctx.frame)
      pass.draw(3, layers)
      pass.end()
    },
  }
}

/** Records nothing: measures the graph's own per-pass CPU cost. */
export function createNoop(i: number): Pass {
  return {
    name: `noop.${i}`,
    kind: 'render',
    reads: [],
    writes: ['canvas'],
    record: () => {},
  }
}

/** V5 / R5: a compute pass appending `count` GPU debug lines per frame. */
export function createGpuLines(count: number): Pass {
  const name = 'bench.gpu-lines'
  let pipeline: GPUComputePipeline | undefined
  let layout: GPUBindGroupLayout | undefined
  return {
    name,
    kind: 'compute',
    reads: [DEBUG_LINES],
    writes: [DEBUG_LINES],
    resources: { [DEBUG_LINES]: DEBUG_LINES_DECL },
    async restore(gpu) {
      layout = gpu.device.createBindGroupLayout({
        label: label(name, 'lines'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.COMPUTE,
            buffer: { type: 'storage' },
          },
        ],
      })
      const empty = gpu.device.createBindGroupLayout({
        label: label(name, 'empty'),
        entries: [],
      })
      pipeline = await computePipeline(gpu, {
        label: label(name, 'pipeline'),
        shader: 'debug/line-bench.wgsl',
        layout: gpu.device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
            empty,
            empty,
            layout,
          ],
        }),
        compute: { entryPoint: 'append' },
      })
    },
    record(encoder, ctx) {
      const pass = encoder.beginComputePass({
        label: label(name, 'pass'),
      })
      pass.setPipeline(pipeline!)
      pass.setBindGroup(0, ctx.frame)
      pass.setBindGroup(3, ctx.gpu.device.createBindGroup({
        layout: layout!,
        entries: [
          {
            binding: 0,
            resource: {
              buffer: ctx.buffer(DEBUG_LINES),
            },
          },
        ],
      }))
      pass.dispatchWorkgroups(Math.ceil(count / 64))
      pass.end()
    },
  }
}

/** V5: `count` CPU debug lines per frame, pushed while the frame records (before `debug.lines` uploads them). */
export function createCpuLines(count: number, draw: () => DebugDraw | undefined): Pass {
  return cpuLinesPass('bench.cpu-lines', () => {
    const d = draw()
    for (let i = 0; i < count; i++) {
      const a = i * 0.0061
      d?.line([Math.cos(a) * 3, 0.02, Math.sin(a) * 3], [Math.cos(a) * 3.3, 0.3, Math.sin(a) * 3.3], { color: '#ff8040' })
    }
  })
}
