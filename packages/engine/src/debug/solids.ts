import type { Gpu } from '../gpu'
import type { Pass } from '../graph'
import type { SceneGpu } from '../scene/gpu'
import type { Handle } from '../scene/store'
import type { Vec3 } from '../utils/mat4'
import { buffer, DEPTH_CLEAR, DEPTH_COMPARE, DEPTH_FORMAT, HDR_FORMAT, label, renderPipeline, upload } from '../gpu'
import { frameLayout } from '../graph'
import { indexOf, NONE } from '../scene/store'
import { memo } from '../utils/memo'
import { primitives, VERTEX_STRIDE } from './primitives'

export interface Sun {
  /** Direction towards the sun. */
  direction: Vec3
  intensity: number
}

export const DEFAULT_SUN: Sun = {
  direction: [0.4, 1, 0.3],
  intensity: 2.5,
}

export const VERTEX_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: VERTEX_STRIDE,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'uint32' },
  ],
}

const geometries = new WeakMap<GPUDevice, Map<string, { vertices: GPUBuffer, indices: GPUBuffer, count: number }>>()

/** The built-in primitives on the GPU, once per device (also bound as storage by the wireframe). */
export function primitiveGeometry(gpu: Gpu) {
  return memo(geometries, gpu.device, 'primitives', () => {
    const { vertices, indices } = primitives()
    const g = {
      vertices: buffer(gpu, label('debug', 'primitives.vertices'), vertices.byteLength, GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
      indices: buffer(gpu, label('debug', 'primitives.indices'), indices.byteLength, GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
      count: indices.length,
    }
    upload(gpu, g.vertices, vertices)
    upload(gpu, g.indices, indices)
    return g
  })
}

const ADD: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one' }
const OUTLINE_PX = 2

/**
 * Scene instances with a built-in primitive mesh, one draw over all slots.
 * - 'lit' (R9b fallback view): Lambert + hemisphere ambient into `hdr` and `depth`, both cleared.
 * - 'overdraw' (a view mode): additive and without depth, into a cleared `hdr`.
 * - 'outline' (R7): the selected instance as an inverted hull, tested against `depth`, over `hdr`.
 */
export function createDebugSolids(world: SceneGpu, sun: Sun = DEFAULT_SUN, mode: 'lit' | 'overdraw' | 'outline' = 'lit', selected: () => Handle = () => NONE): Pass {
  const name = { lit: 'debug.solids', overdraw: 'view.overdraw', outline: 'debug.outline' }[mode]
  const params = new ArrayBuffer(32)
  let pipeline: GPURenderPipeline | undefined
  let layout: GPUBindGroupLayout | undefined
  let group: GPUBindGroup | undefined
  let bound: GPUBuffer | undefined
  let paramBuffer: GPUBuffer | undefined
  new Float32Array(params, 0, 4).set([...sun.direction, sun.intensity])
  new Float32Array(params, 20, 1)[0] = OUTLINE_PX
  return {
    name,
    kind: 'render',
    reads: mode === 'outline'
      ? ['depth']
      : [],
    writes: mode === 'lit'
      ? ['hdr', 'depth']
      : ['hdr'],
    resources: {
      hdr: { format: HDR_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING },
      ...(mode !== 'overdraw' && {
        depth: { format: DEPTH_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING },
      }),
    },
    async restore(gpu) {
      primitiveGeometry(gpu)
      paramBuffer = buffer(gpu, label(name, 'params'), params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
      bound = undefined
      layout = gpu.device.createBindGroupLayout({
        label: label(name, 'scene'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.VERTEX,
            buffer: { type: 'read-only-storage' },
          },
          { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
        ],
      })
      pipeline = await renderPipeline(gpu, {
        label: label(name, 'pipeline'),
        shader: 'debug/solids.wgsl',
        layout: gpu.device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
            layout,
          ],
        }),
        vertex: {
          entryPoint: mode === 'outline'
            ? 'outlineVs'
            : 'vs',
          buffers: [VERTEX_LAYOUT],
        },
        fragment: {
          entryPoint: { lit: 'fs', overdraw: 'overdraw', outline: 'outlineFs' }[mode],
          targets: [
            {
              format: HDR_FORMAT,
              ...(mode === 'overdraw' && {
                blend: { color: ADD, alpha: ADD },
              }),
            },
          ],
        },
        ...(mode !== 'overdraw' && {
          primitive: {
            cullMode: mode === 'lit'
              ? 'back'
              : 'front',
          },
          depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: mode === 'lit', depthCompare: DEPTH_COMPARE },
        }),
      })
    },
    record(encoder, ctx) {
      const { gpu } = ctx
      if (bound !== world.buffer) {
        bound = world.buffer
        group = gpu.device.createBindGroup({
          label: label(name, 'scene'),
          layout: layout!,
          entries: [
            {
              binding: 0,
              resource: { buffer: bound },
            },
            {
              binding: 1,
              resource: { buffer: paramBuffer! },
            },
          ],
        })
      }
      const sel = selected()
      new Uint32Array(params, 16, 1)[0] = sel
      upload(gpu, paramBuffer!, params)
      const pass = encoder.beginRenderPass({
        label: label(name, 'pass'),
        colorAttachments: [
          {
            view: ctx.write('hdr').createView(),
            ...(mode === 'outline'
              ? { loadOp: 'load' as const }
              : {
                  loadOp: 'clear' as const,
                  clearValue: mode === 'lit'
                    ? [0.05, 0.055, 0.065, 1]
                    : [0, 0, 0, 1],
                }),
            storeOp: 'store',
          },
        ],
        ...(mode === 'lit' && {
          depthStencilAttachment: {
            view: ctx.write('depth').createView(),
            depthClearValue: DEPTH_CLEAR,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        }),
        ...(mode === 'outline' && {
          depthStencilAttachment: {
            view: ctx.read('depth').createView(),
            depthReadOnly: true,
          },
        }),
      })
      const g = primitiveGeometry(gpu)
      // shortcut: every slot draws every primitive and the vertex shader clips the mismatches; fine for debug scenes, M06 draws indirectly.
      const count = mode === 'outline'
        ? +world.scene.valid(sel)
        : world.scene.count
      if (count) {
        pass.setPipeline(pipeline!)
        pass.setBindGroup(0, ctx.frame)
        pass.setBindGroup(1, group!)
        pass.setVertexBuffer(0, g.vertices)
        pass.setIndexBuffer(g.indices, 'uint32')
        pass.drawIndexed(g.count, count, 0, 0, mode === 'outline'
          ? indexOf(sel)
          : 0)
      }
      pass.end()
    },
  }
}
