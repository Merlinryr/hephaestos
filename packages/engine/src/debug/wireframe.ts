import type { Pass } from '../graph'
import type { SceneGpu } from '../scene/gpu'
import { buffer, computePipeline, DEPTH_FORMAT, HDR_FORMAT, label, renderPipeline } from '../gpu'
import { frameLayout } from '../graph'
import { MAX_LODS } from '../render/geometry/arena'
import { cullingLists } from '../render/geometry/culling'
import { addPrimitives } from './primitives'

const WIRE_BYTES = 16

/**
 * R8: scene instances as antialiased edges. 'only' (the wireframe view) clears `hdr` first; 'overlay' draws over it.
 * 'lod' (M06 R9, a view mode) fills triangles coloured by LOD. All hide what is behind the scene `depth`.
 * `culled` (M06 R9, a frame with `geometry.late`): what the culling drew, one indirect draw per list, its indexed args
 * converted to non-indexed ones in compute. Otherwise every instance slot at LOD 0 in one draw.
 */
export function createWireframe(world: SceneGpu, mode: 'only' | 'overlay' | 'lod', culled = false): Pass {
  const name = mode === 'overlay'
    ? 'debug.wireframe'
    : `view.${mode === 'only'
      ? 'wireframe'
      : 'lod'}`
  let pipeline: GPURenderPipeline | undefined
  let layout: GPUBindGroupLayout | undefined
  let group: GPUBindGroup | undefined
  let bound: GPUBuffer[] = []
  // Culled path only.
  let convert: { pipeline: GPUComputePipeline, layout: GPUBindGroupLayout, out: GPUBindGroupLayout, draw: GPUBindGroupLayout } | undefined
  let per: { n: number, lists: GPUBuffer, bases: GPUBuffer, wire: GPUBuffer, index: GPUBuffer, drawGroup: GPUBindGroup, out: GPUBindGroup } | undefined
  let convertGroup: GPUBindGroup | undefined
  addPrimitives(world.meshes)
  const storage = (binding: number, visibility: GPUShaderStageFlags, type: GPUBufferBindingType = 'read-only-storage'): GPUBindGroupLayoutEntry => ({
    binding,
    visibility,
    buffer: { type },
  })
  const defines = { CULLED: culled, MAX_LODS: `${MAX_LODS}u` }
  return {
    name,
    kind: 'render',
    reads: ['depth'],
    writes: ['hdr'],
    async restore(gpu) {
      const { device } = gpu
      bound = []
      per = undefined
      layout = device.createBindGroupLayout({
        label: label(name, 'geometry'),
        entries: [
          ...[0, 1, 2, 3].map(b => storage(b, GPUShaderStage.VERTEX)),
          ...culled
            ? [
                { binding: 4, visibility: GPUShaderStage.VERTEX, buffer: {} },
                storage(5, GPUShaderStage.VERTEX),
                storage(6, GPUShaderStage.VERTEX),
              ]
            : [],
        ],
      })
      const groups = [
        frameLayout(gpu),
        layout,
      ]
      if (culled) {
        const empty = device.createBindGroupLayout({
          label: label(name, 'empty'),
          entries: [],
        })
        const c = {
          layout: device.createBindGroupLayout({
            label: label(name, 'convert'),
            entries: [
              { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: {} },
              storage(7, GPUShaderStage.COMPUTE),
              storage(8, GPUShaderStage.COMPUTE),
            ],
          }),
          out: device.createBindGroupLayout({
            label: label(name, 'convert-out'),
            entries: [0, 1].map(b => storage(b, GPUShaderStage.COMPUTE, 'storage')),
          }),
          draw: device.createBindGroupLayout({
            label: label(name, 'draw-index'),
            entries: [
              {
                binding: 0,
                visibility: GPUShaderStage.VERTEX,
                buffer: { hasDynamicOffset: true, minBindingSize: 4 },
              },
            ],
          }),
        }
        groups.push(c.draw)
        convert = {
          ...c,
          pipeline: await computePipeline(gpu, {
            label: label(name, 'convert'),
            shader: 'debug/wireframe.wgsl',
            defines,
            layout: device.createPipelineLayout({
              label: label(name, 'convert'),
              bindGroupLayouts: [empty, c.layout, empty, c.out],
            }),
            compute: { entryPoint: 'convert' },
          }),
        }
      }
      pipeline = await renderPipeline(gpu, {
        label: label(name, 'pipeline'),
        shader: 'debug/wireframe.wgsl',
        defines,
        layout: device.createPipelineLayout({
          label: label(name, 'layout'),
          bindGroupLayouts: groups,
        }),
        vertex: { entryPoint: 'vs' },
        fragment: {
          entryPoint: mode === 'lod'
            ? 'lod'
            : 'fs',
          targets: [
            {
              format: HDR_FORMAT,
              ...(mode !== 'lod' && {
                blend: {
                  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
                  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
                },
              }),
            },
          ],
        },
        ...(mode === 'lod' && {
          primitive: { cullMode: 'back' },
        }),
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'greater-equal' },
      })
    },
    record(encoder, ctx) {
      const { gpu } = ctx
      const { meshes } = world
      const lists = culled
        ? cullingLists()
        : undefined
      if (culled && !lists)
        return
      if (lists && per?.n !== lists.n) {
        const c = convert!
        const align = gpu.caps.limits.minUniformBufferOffsetAlignment
        const draws = 2 * lists.n
        const index = buffer(gpu, label(name, 'draw-index'), draws * align, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
        const data = new Uint32Array(draws * align / 4)
        for (let d = 0; d < draws; d++) data[d * align / 4] = d
        gpu.device.queue.writeBuffer(index, 0, data)
        const bases = buffer(gpu, label(name, 'bases'), draws * 4, GPUBufferUsage.STORAGE)
        const wire = buffer(gpu, label(name, 'wire-args'), draws * WIRE_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT)
        per?.lists.destroy()
        per?.bases.destroy()
        per?.wire.destroy()
        per?.index.destroy()
        per = {
          n: lists.n,
          lists: buffer(gpu, label(name, 'lists'), 16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
          bases,
          wire,
          index,
          drawGroup: gpu.device.createBindGroup({
            label: label(name, 'draw-index'),
            layout: c.draw,
            entries: [
              {
                binding: 0,
                resource: { buffer: index, size: 4 },
              },
            ],
          }),
          out: gpu.device.createBindGroup({
            label: label(name, 'convert-out'),
            layout: c.out,
            entries: [bases, wire].map((b, binding) => ({
              binding,
              resource: { buffer: b },
            })),
          }),
        }
        bound = []
      }
      const buffers = [
        world.buffer,
        meshes.indices,
        meshes.vertices,
        meshes.table,
        ...lists
          ? [
              per!.lists,
              lists.ids,
              per!.bases,
              lists.args,
              lists.slots,
            ]
          : [],
      ]
      if (buffers.some((b, i) => b !== bound[i])) {
        bound = buffers
        group = gpu.device.createBindGroup({
          label: label(name, 'geometry'),
          layout: layout!,
          entries: buffers.slice(0, lists
            ? 7
            : 4).map((buffer, binding) => ({
            binding,
            resource: { buffer },
          })),
        })
        if (lists) {
          convertGroup = gpu.device.createBindGroup({
            label: label(name, 'convert'),
            layout: convert!.layout,
            entries: [
              {
                binding: 4,
                resource: { buffer: per!.lists },
              },
              {
                binding: 7,
                resource: { buffer: lists.args },
              },
              {
                binding: 8,
                resource: { buffer: lists.slots },
              },
            ],
          })
        }
      }
      if (lists) {
        gpu.device.queue.writeBuffer(per!.lists, 0, Uint32Array.of(lists.n, lists.region.args / 4, lists.region.slots / 4, lists.region.ids / 4))
        const c = encoder.beginComputePass({
          label: label(name, 'convert'),
        })
        c.setPipeline(convert!.pipeline)
        c.setBindGroup(1, convertGroup!)
        c.setBindGroup(3, per!.out)
        c.dispatchWorkgroups(Math.ceil(2 * lists.n / 64))
        c.end()
      }
      const pass = encoder.beginRenderPass({
        label: label(name, 'pass'),
        colorAttachments: [
          {
            view: ctx.write('hdr').createView(),
            ...(mode === 'overlay'
              ? { loadOp: 'load' as const }
              : {
                  loadOp: 'clear' as const,
                  clearValue: [0.02, 0.022, 0.026, 1],
                }),
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: ctx.read('depth').createView(),
          depthReadOnly: true,
        },
      })
      pass.setPipeline(pipeline!)
      pass.setBindGroup(0, ctx.frame)
      pass.setBindGroup(1, group!)
      if (lists) {
        const align = gpu.caps.limits.minUniformBufferOffsetAlignment
        // The same slots the culling draws, in both pass regions.
        for (let p = 0; p < 2; p++) {
          meshes.meshes.forEach((m, mesh) => m.lods.forEach((_, lod) => {
            if (!mesh)
              return
            const d = p * lists.n + mesh * MAX_LODS + lod
            pass.setBindGroup(2, per!.drawGroup, [d * align])
            pass.drawIndirect(per!.wire, d * WIRE_BYTES)
          }))
        }
      }
      else if (world.scene.count) {
        pass.draw(meshes.indexCount, world.scene.count)
      }
      pass.end()
    },
  }
}
