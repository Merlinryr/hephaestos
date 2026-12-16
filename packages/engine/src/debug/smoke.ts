import type { Pass } from '../graph'
import { computePipeline, label } from '../gpu'
import { frameLayout } from '../graph'
import { createSamplePass } from './sample-pass'

const SHADER = 'debug/smoke.wgsl'

/** gpu-smoke compute half: an octahedral normal gradient into `smoke.gradient`, at render size. */
export function createSmokeFill(): Pass {
  const name = 'smoke.fill'
  let pipeline: GPUComputePipeline | undefined
  let layout: GPUBindGroupLayout | undefined
  let group: GPUBindGroup | undefined
  let size: readonly [number, number] = [1, 1]
  return {
    name,
    kind: 'compute',
    reads: [],
    writes: ['smoke.gradient'],
    resources: {
      'smoke.gradient': { format: 'rgba8unorm', usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING },
    },
    async restore(gpu) {
      layout = gpu.device.createBindGroupLayout({
        label: label(name, 'write'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.COMPUTE,
            storageTexture: { format: 'rgba8unorm' },
          },
        ],
      })
      pipeline = await computePipeline(gpu, {
        label: label(name, 'pipeline'),
        shader: SHADER,
        layout: gpu.device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
            layout,
          ],
        }),
        compute: { entryPoint: 'fill' },
      })
    },
    setup(ctx) {
      size = ctx.renderSize
      group = ctx.gpu.device.createBindGroup({
        label: label(name, 'write'),
        layout: layout!,
        entries: [
          {
            binding: 0,
            resource: ctx.write('smoke.gradient').createView(),
          },
        ],
      })
    },
    record(encoder, ctx) {
      const pass = encoder.beginComputePass({
        label: label(name, 'pass'),
      })
      pass.setPipeline(pipeline!)
      pass.setBindGroup(0, ctx.frame)
      pass.setBindGroup(1, group!)
      pass.dispatchWorkgroups(Math.ceil(size[0] / 8), Math.ceil(size[1] / 8))
      pass.end()
    },
  }
}

/** gpu-smoke render half: blits `smoke.gradient` to the canvas. */
export function createSmokeBlit(): Pass {
  return createSamplePass({
    name: 'smoke.blit',
    shader: SHADER,
    vertex: 'vs',
    fragment: 'fs',
    sources: ['smoke.gradient'],
  })
}
