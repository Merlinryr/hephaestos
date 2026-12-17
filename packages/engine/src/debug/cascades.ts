import type { Pass } from '../graph'
import { computePipeline, label } from '../gpu'
import { frameLayout } from '../graph'
import { DEBUG_LINES, DEBUG_LINES_DECL } from './draw'

/** M08 R8: the sun cascades' boxes as GPU debug lines, read from the fit's `sun.views`. */
export function createCascadeFrusta(): Pass {
  const name = 'debug.cascades'
  let pipeline: GPUComputePipeline
  const layouts: GPUBindGroupLayout[] = []
  return {
    name,
    kind: 'compute',
    reads: [DEBUG_LINES, 'sun.views'],
    writes: [DEBUG_LINES],
    resources: { [DEBUG_LINES]: DEBUG_LINES_DECL },
    async restore(gpu) {
      const { device } = gpu
      const layout = (type: GPUBufferBindingType) => device.createBindGroupLayout({
        label: label(name, type),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.COMPUTE,
            buffer: { type },
          },
        ],
      })
      layouts[1] = layout('read-only-storage')
      layouts[3] = layout('storage')
      pipeline = await computePipeline(gpu, {
        label: label(name, 'pipeline'),
        shader: 'shadows/frusta.wgsl',
        layout: device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
            layouts[1],
            device.createBindGroupLayout({
              label: label(name, 'empty'),
              entries: [],
            }),
            layouts[3],
          ],
        }),
        compute: { entryPoint: 'main' },
      })
    },
    record(encoder, ctx) {
      const pass = encoder.beginComputePass({
        label: label(name, 'pass'),
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, ctx.frame)
      for (const [group, buffer] of [
        [
          1,
          ctx.buffer('sun.views'),
        ],
        [
          3,
          ctx.buffer(DEBUG_LINES),
        ],
      ] as const) {
        pass.setBindGroup(group, ctx.gpu.device.createBindGroup({
          label: label(name, `group${group}`),
          layout: layouts[group]!,
          entries: [
            {
              binding: 0,
              resource: { buffer },
            },
          ],
        }))
      }
      pass.dispatchWorkgroups(1)
      pass.end()
    },
  }
}
