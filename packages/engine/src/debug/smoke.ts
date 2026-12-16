import type { EngineModule } from '../core/engine'
import { computePipeline, label, renderPipeline, sampler, texture } from '../gpu'

const SIZE = 256

/** gpu-smoke scene: one compute pass writes a gradient, one render pass blits it. Built on the public gpu/ surface only. */
export function createSmoke(): EngineModule {
  let state: { fill: GPUComputePipeline, blit: GPURenderPipeline, write: GPUBindGroup, read: GPUBindGroup, gradient: GPUTexture } | undefined
  return {
    async restore(gpu) {
      const { device } = gpu
      const writeLayout = device.createBindGroupLayout({
        label: label('smoke', 'write'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.COMPUTE,
            storageTexture: { format: 'rgba8unorm' },
          },
        ],
      })
      const readLayout = device.createBindGroupLayout({
        label: label('smoke', 'read'),
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        ],
      })
      const [fill, blit] = await Promise.all([
        computePipeline(gpu, {
          label: label('smoke', 'fill'),
          shader: 'debug/smoke.wgsl',
          layout: device.createPipelineLayout({
            label: label('smoke', 'fill'),
            bindGroupLayouts: [writeLayout],
          }),
          compute: { entryPoint: 'fill' },
        }),
        renderPipeline(gpu, {
          label: label('smoke', 'blit'),
          shader: 'debug/smoke.wgsl',
          layout: device.createPipelineLayout({
            label: label('smoke', 'blit'),
            bindGroupLayouts: [readLayout],
          }),
          vertex: { entryPoint: 'vs' },
          fragment: {
            entryPoint: 'fs',
            targets: [
              { format: gpu.format },
            ],
          },
        }),
      ])
      const gradient = texture(gpu, label('smoke', 'gradient'), {
        size: [SIZE, SIZE],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      })
      const view = gradient.createView()
      state?.gradient.destroy()
      state = {
        fill,
        blit,
        gradient,
        write: device.createBindGroup({
          label: label('smoke', 'write'),
          layout: writeLayout,
          entries: [
            { binding: 0, resource: view },
          ],
        }),
        read: device.createBindGroup({
          label: label('smoke', 'read'),
          layout: readLayout,
          entries: [
            { binding: 0, resource: view },
            {
              binding: 1,
              resource: sampler(gpu, { magFilter: 'linear', minFilter: 'linear' }),
            },
          ],
        }),
      }
    },
    encode(encoder, target) {
      if (!state)
        return
      const compute = encoder.beginComputePass({
        label: label('smoke', 'fill'),
      })
      compute.setPipeline(state.fill)
      compute.setBindGroup(0, state.write)
      compute.dispatchWorkgroups(SIZE / 8, SIZE / 8)
      compute.end()
      const pass = encoder.beginRenderPass({
        label: label('smoke', 'blit'),
        colorAttachments: [
          { view: target, loadOp: 'load', storeOp: 'store' },
        ],
      })
      pass.setPipeline(state.blit)
      pass.setBindGroup(0, state.read)
      pass.draw(3)
      pass.end()
    },
  }
}
