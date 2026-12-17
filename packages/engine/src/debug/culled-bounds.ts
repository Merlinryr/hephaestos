import type { Pass } from '../graph'
import type { SceneGpu } from '../scene/gpu'
import { computePipeline, label } from '../gpu'
import { frameLayout } from '../graph'
import { cullingLists } from '../render/geometry/culling'
import { DEBUG_LINES, DEBUG_LINES_DECL } from './draw'

/** M06 R9: the bounds of instances the culling rejected this frame, appended as GPU debug lines (M05 R5). */
export function createCulledBounds(world: SceneGpu): Pass {
  const name = 'debug.culled-bounds'
  let pipeline: GPUComputePipeline | undefined
  let layout: GPUBindGroupLayout | undefined
  let lines: GPUBindGroupLayout | undefined
  return {
    name,
    kind: 'compute',
    // After the culling writes this frame's flags.
    reads: [DEBUG_LINES, 'depth'],
    writes: [DEBUG_LINES],
    resources: { [DEBUG_LINES]: DEBUG_LINES_DECL },
    async restore(gpu) {
      const { device } = gpu
      layout = device.createBindGroupLayout({
        label: label(name, 'scene'),
        entries: [0, 1, 2].map(binding => ({
          binding,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: 'read-only-storage' as const },
        })),
      })
      lines = device.createBindGroupLayout({
        label: label(name, 'lines'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.COMPUTE,
            buffer: { type: 'storage' },
          },
        ],
      })
      const empty = device.createBindGroupLayout({
        label: label(name, 'empty'),
        entries: [],
      })
      pipeline = await computePipeline(gpu, {
        label: label(name, 'pipeline'),
        shader: 'debug/culled-bounds.wgsl',
        layout: device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
            layout,
            empty,
            lines,
          ],
        }),
        compute: { entryPoint: 'main' },
      })
    },
    record(encoder, ctx) {
      const lists = cullingLists()
      if (!lists || !world.scene.count)
        return
      const { device } = ctx.gpu
      const pass = encoder.beginComputePass({
        label: label(name, 'pass'),
      })
      pass.setPipeline(pipeline!)
      pass.setBindGroup(0, ctx.frame)
      pass.setBindGroup(1, device.createBindGroup({
        layout: layout!,
        entries: [world.buffer, world.meshes.table, lists.visible].map((buffer, binding) => ({
          binding,
          resource: { buffer },
        })),
      }))
      pass.setBindGroup(3, device.createBindGroup({
        layout: lines!,
        entries: [
          {
            binding: 0,
            resource: {
              buffer: ctx.buffer(DEBUG_LINES),
            },
          },
        ],
      }))
      // shortcut: one dimension caps dispatches at ~4.2M instances, as in the culling.
      pass.dispatchWorkgroups(Math.ceil(world.scene.count / 64))
      pass.end()
    },
  }
}
