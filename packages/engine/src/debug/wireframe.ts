import type { Pass } from '../graph'
import type { SceneGpu } from '../scene/gpu'
import { DEPTH_FORMAT, HDR_FORMAT, label, renderPipeline } from '../gpu'
import { frameLayout } from '../graph'
import { addPrimitives } from './primitives'

/**
 * R8: scene instances as antialiased edges. 'only' (the wireframe view) clears `hdr` first; 'overlay' draws over it.
 * Both hide edges behind the scene `depth`.
 * shortcut: LOD 0 of every slot; the compute pass that turns M06 indexed indirect args into non-indexed ones is M06 R9.
 */
export function createWireframe(world: SceneGpu, mode: 'only' | 'overlay'): Pass {
  const name = mode === 'only'
    ? 'view.wireframe'
    : 'debug.wireframe'
  let pipeline: GPURenderPipeline | undefined
  let layout: GPUBindGroupLayout | undefined
  let group: GPUBindGroup | undefined
  let bound: GPUBuffer[] = []
  addPrimitives(world.meshes)
  return {
    name,
    kind: 'render',
    reads: ['depth'],
    writes: ['hdr'],
    async restore(gpu) {
      bound = []
      layout = gpu.device.createBindGroupLayout({
        label: label(name, 'geometry'),
        entries: [0, 1, 2, 3].map(binding => ({
          binding,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage' as const },
        })),
      })
      pipeline = await renderPipeline(gpu, {
        label: label(name, 'pipeline'),
        shader: 'debug/wireframe.wgsl',
        layout: gpu.device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
            layout,
          ],
        }),
        vertex: { entryPoint: 'vs' },
        fragment: {
          entryPoint: 'fs',
          targets: [
            {
              format: HDR_FORMAT,
              blend: {
                color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
                alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
              },
            },
          ],
        },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater-equal' },
      })
    },
    record(encoder, ctx) {
      const { meshes } = world
      const buffers = [
        world.buffer,
        meshes.indices,
        meshes.vertices,
        meshes.table,
      ]
      if (buffers.some((b, i) => b !== bound[i])) {
        bound = buffers
        group = ctx.gpu.device.createBindGroup({
          layout: layout!,
          entries: buffers.map((buffer, binding) => ({
            binding,
            resource: { buffer },
          })),
        })
      }
      const pass = encoder.beginRenderPass({
        label: label(name, 'pass'),
        colorAttachments: [
          {
            view: ctx.write('hdr').createView(),
            ...(mode === 'only'
              ? {
                  loadOp: 'clear' as const,
                  clearValue: [0.02, 0.022, 0.026, 1],
                }
              : { loadOp: 'load' as const }),
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: ctx.read('depth').createView(),
          depthReadOnly: true,
        },
      })
      if (world.scene.count) {
        pass.setPipeline(pipeline!)
        pass.setBindGroup(0, ctx.frame)
        pass.setBindGroup(1, group!)
        pass.draw(meshes.indexCount, world.scene.count)
      }
      pass.end()
    },
  }
}
