import type { Defines } from '../gpu'
import type { Pass, ResourceDecl } from '../graph'
import { computePipeline, sampler } from '../gpu'
import { frameLayout } from '../graph'

type Input = 'depth' | 'array' | 'float' | 'uint' | 'buffer' | 'sampler' | 'nearest'
export function kernel(name: string, shader: string, inputs: Record<string, Input>, outputs: Record<string, ResourceDecl>, defines: Defines = {}, dispatch: 'render' | 'output' | 'single' = 'render'): Pass {
  let pipeline: GPUComputePipeline
  let layout: GPUBindGroupLayout
  let group: GPUBindGroup
  const bindings: GPUBindGroupLayoutEntry[] = []
  function add(desc: Omit<GPUBindGroupLayoutEntry, 'binding' | 'visibility'>) {
    bindings.push({ binding: bindings.length, visibility: GPUShaderStage.COMPUTE, ...desc })
  }
  for (const kind of Object.values(inputs)) {
    if (kind === 'buffer') {
      add({
        buffer: { type: 'read-only-storage' },
      })
    }
    else if (kind === 'sampler') {
      add({ sampler: {} })
    }
    else if (kind === 'nearest') {
      add({
        sampler: { type: 'non-filtering' },
      })
    }
    else if (kind === 'array') {
      add({
        texture: { sampleType: 'depth', viewDimension: '2d-array' },
      })
    }
    else {
      add({
        texture: { sampleType: kind },
      })
    }
  }
  for (const o of Object.values(outputs)) {
    if ('format' in o) {
      add({
        storageTexture: { format: o.format },
      })
    }
    else {
      add({
        buffer: { type: 'storage' },
      })
    }
  }
  return {
    name,
    kind: 'compute',
    reads: Object.keys(inputs).filter(n => inputs[n] !== 'sampler' && inputs[n] !== 'nearest'),
    writes: Object.keys(outputs),
    resources: outputs,
    async restore(gpu) {
      layout = gpu.device.createBindGroupLayout({ label: name, entries: bindings })
      pipeline = await computePipeline(gpu, {
        label: name,
        shader,
        defines,
        layout: gpu.device.createPipelineLayout({
          label: name,
          bindGroupLayouts: [
            frameLayout(gpu),
            layout,
          ],
        }),
        compute: { entryPoint: 'main' },
      })
    },
    setup(ctx) {
      const resources: GPUBindingResource[] = []
      for (const [key, kind] of Object.entries(inputs)) {
        if (kind === 'buffer') {
          resources.push({
            buffer: ctx.buffer(key),
          })
        }
        else if (kind === 'sampler') {
          resources.push(sampler(ctx.gpu, { minFilter: 'linear', magFilter: 'linear' }))
        }
        else if (kind === 'nearest') {
          resources.push(sampler(ctx.gpu))
        }
        else {
          resources.push(ctx.read(key).createView())
        }
      }
      for (const [key, o] of Object.entries(outputs)) {
        if ('format' in o) {
          resources.push(ctx.write(key).createView())
        }
        else {
          resources.push({
            buffer: ctx.buffer(key),
          })
        }
      }
      group = ctx.gpu.device.createBindGroup({
        label: name,
        layout,
        entries: resources.map((resource, binding) => ({ binding, resource })),
      })
    },
    record(encoder, ctx) {
      for (const [key, o] of Object.entries(outputs)) {
        if (!('format' in o) && (o.usage & GPUBufferUsage.COPY_DST))
          encoder.clearBuffer(ctx.buffer(key))
      }
      const pass = encoder.beginComputePass({ label: name })
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, ctx.frame)
      pass.setBindGroup(1, group)
      const [x, y] = dispatch === 'output'
        ? ctx.outputSize
        : ctx.renderSize
      if (dispatch === 'single')
        pass.dispatchWorkgroups(1)
      else pass.dispatchWorkgroups(Math.ceil(x / 8), Math.ceil(y / 8))
      pass.end()
    },
  }
}
