import type { Pass } from '../graph'
import { HDR_FORMAT, label, renderPipeline } from '../gpu'
import { frameLayout } from '../graph'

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
