import type { Defines } from '../gpu'
import type { Pass, ResourceDecl } from '../graph'
import { computePipeline, sampler } from '../gpu'
import { frameLayout } from '../graph'

type Input = (() => GPUBuffer) | 'depth' | 'array' | 'float' | 'uint' | 'buffer' | 'sampler' | 'nearest'
export function kernel(name: string, shader: string, inputs: Record<string, Input>, outputs: Record<string, ResourceDecl>, defines: Defines = {}, dispatch: 'render' | 'output' | 'single' | 'half' | 'quarter' | number = 'render'): Pass {
  let pipeline: GPUComputePipeline
  let layout: GPUBindGroupLayout
  // Graph resources remain fixed for one context except the two history slots.
  // External arena buffers can grow independently, so always rebind those on setup.
  const reusable = !Object.values(inputs).some(input => typeof input === 'function')
    && !('canvas' in inputs || 'canvas' in outputs)
  const groups = new WeakMap<object, GPUBindGroup[]>()
  let group: GPUBindGroup
  const bindings: GPUBindGroupLayoutEntry[] = []
  function add(desc: Omit<GPUBindGroupLayoutEntry, 'binding' | 'visibility'>) {
    bindings.push({ binding: bindings.length, visibility: GPUShaderStage.COMPUTE, ...desc })
  }
  for (const kind of Object.values(inputs)) {
    if (typeof kind === 'function' || kind === 'buffer') {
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
    reads: Object.keys(inputs).filter(n => typeof inputs[n] !== 'function' && inputs[n] !== 'sampler' && inputs[n] !== 'nearest'),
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
      const slot = ctx.historySlot
      const cached = groups.get(ctx)
      if (slot !== undefined && cached?.[slot]) {
        group = cached[slot]
        return
      }
      const resources: GPUBindingResource[] = []
      for (const [key, kind] of Object.entries(inputs)) {
        if (typeof kind === 'function' || kind === 'buffer') {
          resources.push({
            buffer: typeof kind === 'function'
              ? kind()
              : ctx.buffer(key),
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
      if (reusable && slot !== undefined) {
        const pair = cached ?? []
        pair[slot] = group
        groups.set(ctx, pair)
      }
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
      if (typeof dispatch === 'number') {
        pass.dispatchWorkgroups(dispatch)
      }
      else if (dispatch === 'single') {
        pass.dispatchWorkgroups(1)
      }
      else {
        const span = {
          render: 8,
          output: 8,
          half: 16,
          quarter: 32,
        }[dispatch]
        pass.dispatchWorkgroups(Math.ceil(x / span), Math.ceil(y / span))
      }
      pass.end()
    },
  }
}
