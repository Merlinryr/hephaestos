import type { Defines } from '../gpu/preprocess'
import type { Pass, ResourceDecl } from '../graph'
import { label, renderPipeline, sampler } from '../gpu'
import { CANVAS, frameLayout } from '../graph'

interface SamplePassDesc {
  name: string
  shader: string
  vertex: string
  fragment: string
  /** Bound at group 1: linear sampler at 0, then each texture from 1. */
  sources: string[]
  target?: string
  /** Target format; defaults to the canvas format. */
  format?: GPUTextureFormat
  resources?: Record<string, ResourceDecl>
  /** Clears the target first; otherwise loads it. */
  clear?: GPUColor
  blend?: GPUBlendState
  /** Per source; default 'float'. Depth textures bind as 'unfilterable-float' (read with textureLoad). */
  sampleTypes?: Record<string, GPUTextureSampleType>
  defines?: Defines
}

/** A render pass that samples textures and draws 3 vertices into one target: blits, fullscreen post, test geometry. */
export function createSamplePass({ name, shader, vertex, fragment, sources, target = CANVAS, format, resources, clear, blend, sampleTypes = {}, defines }: SamplePassDesc): Pass {
  let pipeline: GPURenderPipeline | undefined
  let layout: GPUBindGroupLayout | undefined
  let group: GPUBindGroup | undefined
  return {
    name,
    kind: 'render',
    reads: sources,
    writes: [target],
    ...(resources && { resources }),
    async restore(gpu) {
      layout = gpu.device.createBindGroupLayout({
        label: label(name, 'sample'),
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
          ...sources.map((n, i) => ({
            binding: i + 1,
            visibility: GPUShaderStage.FRAGMENT,
            texture: { sampleType: sampleTypes[n] ?? 'float' },
          })),
        ],
      })
      pipeline = await renderPipeline(gpu, {
        label: label(name, 'pipeline'),
        shader,
        ...(defines && { defines }),
        layout: gpu.device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
            layout,
          ],
        }),
        vertex: { entryPoint: vertex },
        fragment: {
          entryPoint: fragment,
          targets: [
            {
              format: format ?? gpu.format,
              ...(blend && { blend }),
            },
          ],
        },
      })
    },
    setup(ctx) {
      group = ctx.gpu.device.createBindGroup({
        label: label(name, 'sample'),
        layout: layout!,
        entries: [
          {
            binding: 0,
            resource: sampler(ctx.gpu, { magFilter: 'linear', minFilter: 'linear' }),
          },
          ...sources.map((n, i) => ({
            binding: i + 1,
            resource: ctx.read(n).createView(),
          })),
        ],
      })
    },
    record(encoder, ctx) {
      const pass = encoder.beginRenderPass({
        label: label(name, 'pass'),
        colorAttachments: [
          {
            view: ctx.write(target).createView(),
            ...(clear
              ? { loadOp: 'clear', clearValue: clear }
              : { loadOp: 'load' }),
            storeOp: 'store',
          },
        ],
      })
      pass.setPipeline(pipeline!)
      pass.setBindGroup(0, ctx.frame)
      pass.setBindGroup(1, group!)
      pass.draw(3)
      pass.end()
    },
  }
}
