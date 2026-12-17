import type { Pass } from '../graph'
import type { SceneGpu } from '../scene/gpu'
import type { Handle } from '../scene/store'
import type { Vec3 } from '../utils/mat4'
import { buffer, DEPTH_CLEAR, DEPTH_COMPARE, DEPTH_FORMAT, HDR_FORMAT, label, renderPipeline, upload } from '../gpu'
import { frameLayout } from '../graph'
import { VERTEX_LAYOUT } from '../render/geometry/arena'
import { indexOf, NONE } from '../scene/store'
import { addPrimitives } from './primitives'

export interface Sun {
  /** Direction towards the sun. */
  direction: Vec3
  intensity: number
}

export const DEFAULT_SUN: Sun = {
  direction: [0.4, 1, 0.3],
  intensity: 2.5,
}

const ADD: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one' }
const OUTLINE_PX = 2

/**
 * Scene instances with a built-in primitive mesh, one draw over all slots.
 * - 'lit' (R9b fallback view): Lambert + hemisphere ambient into `hdr` and `depth`, both cleared.
 * - 'overdraw' (a view mode): additive and without depth, into a cleared `hdr`.
 * - 'outline' (R7): the selected instance as an inverted hull, tested against `depth`, over `hdr`.
 * `depth` names the depth resource: tests write the solids' depth beside the geometry's (M06).
 */
export function createDebugSolids(world: SceneGpu, sun: Sun = DEFAULT_SUN, mode: 'lit' | 'overdraw' | 'outline' = 'lit', selected: () => Handle = () => NONE, depth = 'depth'): Pass {
  const name = { lit: 'debug.solids', overdraw: 'view.overdraw', outline: 'debug.outline' }[mode]
  const params = new ArrayBuffer(32)
  let pipeline: GPURenderPipeline | undefined
  let layout: GPUBindGroupLayout | undefined
  let group: GPUBindGroup | undefined
  let bound: GPUBuffer[] = []
  let paramBuffer: GPUBuffer | undefined
  new Float32Array(params, 0, 4).set([...sun.direction, sun.intensity])
  new Float32Array(params, 20, 1)[0] = OUTLINE_PX
  addPrimitives(world.meshes)
  return {
    name,
    kind: 'render',
    reads: mode === 'outline'
      ? [depth]
      : [],
    writes: mode === 'lit'
      ? ['hdr', depth]
      : ['hdr'],
    resources: {
      hdr: { format: HDR_FORMAT, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING },
      ...(mode !== 'overdraw' && {
        [depth]: { format: DEPTH_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING },
      }),
    },
    async restore(gpu) {
      paramBuffer = buffer(gpu, label(name, 'params'), params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
      bound = []
      layout = gpu.device.createBindGroupLayout({
        label: label(name, 'scene'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.VERTEX,
            buffer: { type: 'read-only-storage' },
          },
          { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
          {
            binding: 2,
            visibility: GPUShaderStage.VERTEX,
            buffer: { type: 'read-only-storage' },
          },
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
      const buffers = [world.buffer, paramBuffer!, world.meshes.table]
      if (buffers.some((b, i) => b !== bound[i])) {
        bound = buffers
        group = gpu.device.createBindGroup({
          label: label(name, 'scene'),
          layout: layout!,
          entries: buffers.map((buffer, binding) => ({
            binding,
            resource: { buffer },
          })),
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
            view: ctx.write(depth).createView(),
            depthClearValue: DEPTH_CLEAR,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        }),
        ...(mode === 'outline' && {
          depthStencilAttachment: {
            view: ctx.read(depth).createView(),
            depthReadOnly: true,
          },
        }),
      })
      // shortcut: every slot draws every mesh and the vertex shader clips the mismatches; fine for debug scenes, M06 draws indirectly.
      const count = mode === 'outline'
        ? +world.scene.valid(sel)
        : world.scene.count
      if (count) {
        pass.setPipeline(pipeline!)
        pass.setBindGroup(0, ctx.frame)
        pass.setBindGroup(1, group!)
        world.meshes.draw(pass, count, mode === 'outline'
          ? indexOf(sel)
          : 0)
      }
      pass.end()
    },
  }
}
