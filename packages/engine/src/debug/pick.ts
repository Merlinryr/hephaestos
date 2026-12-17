import type { Gpu } from '../gpu'
import type { SceneGpu } from '../scene/gpu'
import type { Handle } from '../scene/store'
import type { Mat4 } from '../utils/mat4'
import { buffer, DEPTH_CLEAR, DEPTH_COMPARE, DEPTH_FORMAT, label, renderPipeline, texture, upload } from '../gpu'
import { VERTEX_LAYOUT } from '../render/geometry/arena'
import { NONE } from '../scene/store'
import { mul } from '../utils/mat4'
import { addPrimitives } from './primitives'
import { copyTexture } from './readback'

/** Maps the pixel (x, y) of a width × height target to the whole clip space, so a 1×1 target sees only it. */
export function pickMatrix(x: number, y: number, width: number, height: number): Mat4 {
  const cx = (x + 0.5) / width * 2 - 1
  const cy = 1 - (y + 0.5) / height * 2
  return [
    width,
    0,
    0,
    0,
    0,
    height,
    0,
    0,
    0,
    0,
    1,
    0,
    -cx * width,
    -cy * height,
    0,
    1,
  ]
}

/** R7: the handle under a pixel, rendered only when asked (one 1×1 id draw, one 4-byte readback). NONE for the background. */
export function createPicker(world: SceneGpu) {
  addPrimitives(world.meshes)
  let device: GPUDevice | undefined
  let state: { pipeline: GPURenderPipeline, layout: GPUBindGroupLayout, matrix: GPUBuffer, id: GPUTexture, depth: GPUTexture } | undefined
  const setup = async (gpu: Gpu) => {
    if (device === gpu.device && state)
      return state
    device = gpu.device
    const layout = gpu.device.createBindGroupLayout({
      label: label('debug.pick', 'layout'),
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: {} },
        {
          binding: 1,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage' },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage' },
        },
      ],
    })
    return state = {
      layout,
      pipeline: await renderPipeline(gpu, {
        label: label('debug.pick', 'pipeline'),
        shader: 'debug/pick.wgsl',
        layout: gpu.device.createPipelineLayout({
          label: label('debug.pick', 'layout'),
          bindGroupLayouts: [layout],
        }),
        vertex: {
          entryPoint: 'vs',
          buffers: [VERTEX_LAYOUT],
        },
        fragment: {
          entryPoint: 'fs',
          targets: [
            { format: 'r32uint' },
          ],
        },
        primitive: { cullMode: 'back' },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: DEPTH_COMPARE },
      }),
      matrix: buffer(gpu, label('debug.pick', 'matrix'), 64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
      id: texture(gpu, label('debug.pick', 'id'), {
        size: [1, 1],
        format: 'r32uint',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      }),
      depth: texture(gpu, label('debug.pick', 'depth'), {
        size: [1, 1],
        format: DEPTH_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      }),
    }
  }

  /** (x, y) in target pixels of a width × height view whose view-projection is viewProj. */
  return async (gpu: Gpu, viewProj: Mat4, x: number, y: number, width: number, height: number): Promise<Handle> => {
    const s = await setup(gpu)
    upload(gpu, s.matrix, new Float32Array(mul(pickMatrix(x, y, width, height), viewProj)))
    const encoder = gpu.device.createCommandEncoder({
      label: label('debug.pick', 'encoder'),
    })
    const pass = encoder.beginRenderPass({
      label: label('debug.pick', 'pass'),
      colorAttachments: [
        {
          view: s.id.createView(),
          loadOp: 'clear',
          clearValue: [NONE, 0, 0, 0],
          storeOp: 'store',
        },
      ],
      depthStencilAttachment: {
        view: s.depth.createView(),
        depthClearValue: DEPTH_CLEAR,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    })
    if (world.scene.count) {
      pass.setPipeline(s.pipeline)
      pass.setBindGroup(0, gpu.device.createBindGroup({
        layout: s.layout,
        entries: [
          {
            binding: 0,
            resource: { buffer: s.matrix },
          },
          {
            binding: 1,
            resource: { buffer: world.buffer },
          },
          {
            binding: 2,
            resource: { buffer: world.meshes.table },
          },
        ],
      }))
      world.meshes.draw(pass, world.scene.count)
    }
    pass.end()
    const read = copyTexture(gpu, encoder, s.id)
    gpu.device.queue.submit([
      encoder.finish(),
    ])
    return (await read()).data.getUint32(0, true)
  }
}
