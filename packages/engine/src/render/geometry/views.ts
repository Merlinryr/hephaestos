import type { Gpu } from '../../gpu/device'
import type { Pass } from '../../graph/pass'
import type { SceneGpu } from '../../scene/gpu'
import { BIND_GROUP, DEPTH_CLEAR, DEPTH_COMPARE, DEPTH_FORMAT, label } from '../../gpu/conventions'
import { computePipeline, renderPipeline } from '../../gpu/pipeline'
import { buffer, GrowBuffer } from '../../gpu/resources'
import { frameLayout } from '../../graph/graph'
import { MAX_LODS, VERTEX_LAYOUT } from './arena'
import { ARGS_BYTES, SLOT_BYTES, storage, WORKGROUP } from './culling'

export const MAX_VIEWS = 4

export interface GeometryViewsDesc {
  name: string
  /** Graph buffer of `count` view-projection matrices (`mat4x4f`, 64 B each), written by an earlier pass (M08's cascade fit). */
  sunProxy?: boolean
  mask?: string
  views: string
  count: number
  /** Graph texture this pass declares: `depth32float`, `count` layers of `size`. Reverse-Z like the main view: cleared to 0. */
  depth: string
  size: readonly [number, number]
}

/**
 * M06 R13: extra views (shadow cascades) culled and drawn on the M06 indirect path, apart from the main camera's two passes.
 * One dispatch tests every live instance against every view, frustum only (no HZB), at the main camera's LOD, into a slot
 * range per view. Then one depth-only render pass per view into its layer of `depth`, one indirect draw per slot.
 */
export function createGeometryViews(world: SceneGpu, { name, views, count, depth, size, mask, sunProxy = false }: GeometryViewsDesc): Pass {
  if (count < 1 || count > MAX_VIEWS)
    throw new Error(`${name}: 1 to ${MAX_VIEWS} views, got ${count}`)
  let dev: {
    gpu: Gpu
    rank: GrowBuffer
    ids: GrowBuffer
    counters: GPUBuffer
    compact: Record<'cullViews' | 'scan' | 'scatterViews', GPUComputePipeline>
    compactLayout: GPUBindGroupLayout
    proxy: GPURenderPipeline
    draw: GPURenderPipeline
    drawLayout: GPUBindGroupLayout
    viewLayout: GPUBindGroupLayout
    slotLayout: GPUBindGroupLayout
    viewIndex: GPUBuffer
  } | undefined
  let lists: { n: number, slots: GPUBuffer, args: GPUBuffer, index: { buffer: GPUBuffer, group: GPUBindGroup } | undefined } | undefined
  let groups: { bundles: GPURenderBundle[], key: GPUBuffer[], compact: GPUBindGroup, draw: GPUBindGroup, view: GPUBindGroup } | undefined
  const align = (gpu: Gpu) => gpu.caps.limits.minUniformBufferOffsetAlignment

  // A buffer of uniform u32s, the i-th at offset i × alignment, for dynamic offsets.
  function indices(gpu: Gpu, n: number, what: string) {
    const a = align(gpu)
    const b = buffer(gpu, label(name, what), n * a, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
    const data = new Uint32Array(n * a / 4)
    for (let k = 0; k < n; k++) data[k * a / 4] = k
    gpu.device.queue.writeBuffer(b, 0, data)
    return b
  }

  function slotLists(gpu: Gpu, n: number) {
    if (lists?.n === n)
      return lists
    lists?.slots.destroy()
    lists?.args.destroy()
    lists?.index?.buffer.destroy()
    groups = undefined
    const index = gpu.caps.features.has('indirect-first-instance')
      ? undefined
      : indices(gpu, count * n, 'slot-index')
    return lists = {
      n,
      slots: buffer(gpu, label(name, 'slots'), count * n * SLOT_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
      args: buffer(gpu, label(name, 'args'), count * n * ARGS_BYTES, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT),
      index: index && {
        buffer: index,
        group: gpu.device.createBindGroup({
          label: label(name, 'slot-index'),
          layout: dev!.slotLayout,
          entries: [
            {
              binding: 0,
              resource: { buffer: index, size: 4 },
            },
          ],
        }),
      },
    }
  }

  return {
    name,
    kind: 'render',
    reads: mask
      ? [views, mask]
      : [views],
    writes: [depth],
    resources: {
      [depth]: {
        format: DEPTH_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
        size,
        layers: count,
      },
    },
    async restore(gpu) {
      const { device } = gpu
      const compactLayout = device.createBindGroupLayout({
        label: label(name, 'compact'),
        entries: [
          storage(0, GPUShaderStage.COMPUTE),
          storage(1, GPUShaderStage.COMPUTE),
          ...[3, 4, 5, 6, 7].map(b => storage(b, GPUShaderStage.COMPUTE, 'storage')),
          storage(8, GPUShaderStage.COMPUTE),
          ...(mask
            ? [
                { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: {} },
              ]
            : []),
        ],
      })
      const layout = device.createPipelineLayout({
        label: label(name, 'compact'),
        bindGroupLayouts: [
          frameLayout(gpu),
          compactLayout,
        ],
      })
      const entries = ['cullViews', 'scan', 'scatterViews'] as const
      const compact = await Promise.all(entries.map(entryPoint => computePipeline(gpu, {
        label: label(name, entryPoint),
        shader: 'geometry/compact.wgsl',
        defines: {
          VIEW: true,
          SUN_PROXY: sunProxy,
          RECEIVERS: !!mask,
          MAX_LODS: `${MAX_LODS}u`,
        },
        layout,
        compute: { entryPoint },
      })))
      const drawLayout = device.createBindGroupLayout({
        label: label(name, 'draw'),
        entries: [0, 1, 2].map(b => storage(b, GPUShaderStage.VERTEX)),
      })
      const dynamic = (binding: number): GPUBindGroupLayoutEntry => ({
        binding,
        visibility: GPUShaderStage.VERTEX,
        buffer: { hasDynamicOffset: true, minBindingSize: 4 },
      })
      const viewLayout = device.createBindGroupLayout({
        label: label(name, 'view'),
        entries: [
          storage(0, GPUShaderStage.VERTEX),
          dynamic(1),
        ],
      })
      const slotLayout = device.createBindGroupLayout({
        label: label(name, 'slot-index'),
        entries: [
          dynamic(0),
        ],
      })
      const at: GPUBindGroupLayout[] = []
      at[BIND_GROUP.frame] = frameLayout(gpu)
      at[BIND_GROUP.pass] = drawLayout
      at[BIND_GROUP.material] = viewLayout
      if (!gpu.caps.features.has('indirect-first-instance'))
        at[BIND_GROUP.draw] = slotLayout
      const pipeline = (proxy: boolean) => renderPipeline(gpu, {
        label: label(name, 'draw'),
        shader: 'geometry/prepass.wgsl',
        defines: { VIEW: true },
        layout: device.createPipelineLayout({
          label: label(name, 'draw'),
          bindGroupLayouts: at,
        }),
        vertex: {
          entryPoint: proxy ? 'caster' : 'vs',
          buffers: [VERTEX_LAYOUT],
        },
        primitive: {
          cullMode: proxy ? 'none' : 'back',
        },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: DEPTH_COMPARE },
      })
      const draw = await pipeline(false)
      const proxy = sunProxy
        ? await pipeline(true)
        : draw
      dev = {
        proxy,
        gpu,
        rank: new GrowBuffer(gpu, label(name, 'rank'), count * world.scene.capacity * 4, GPUBufferUsage.STORAGE),
        ids: new GrowBuffer(gpu, label(name, 'ids'), count * world.scene.capacity * 4, GPUBufferUsage.STORAGE),
        // Unused: the main culling owns the R9 counters.
        counters: buffer(gpu, label(name, 'counters'), 16, GPUBufferUsage.STORAGE),
        compact: Object.fromEntries(entries.map((e, i) => [e, compact[i]!])) as NonNullable<typeof dev>['compact'],
        compactLayout,
        draw,
        drawLayout,
        viewLayout,
        slotLayout,
        viewIndex: indices(gpu, count, 'view-index'),
      }
      lists = undefined
      groups = undefined
    },
    record(encoder, ctx) {
      const d = dev!
      const { device } = d.gpu
      // `rank` rows are one per view: its size sets the instance capacity the shader sees.
      d.rank.reserve(count * world.scene.capacity * 4)
      d.ids.reserve(count * world.scene.capacity * 4)
      const s = slotLists(d.gpu, world.meshes.meshes.length * MAX_LODS)
      const viewsBuffer = ctx.buffer(views)
      const key = [
        world.meshes.vertices,
        world.meshes.indices,
        world.buffer,
        world.meshes.table,
        d.rank.buffer,
        d.ids.buffer,
        s.slots,
        viewsBuffer,
        ...(mask
          ? [
              ctx.buffer(mask),
            ]
          : []),
      ]
      if (!groups || key.some((b, i) => b !== groups!.key[i])) {
        const whole = (b: GPUBuffer) => ({ buffer: b })
        groups = {
          bundles: [],
          key,
          compact: device.createBindGroup({
            label: label(name, 'compact'),
            layout: d.compactLayout,
            entries: [
              [
                0,
                whole(world.buffer),
              ],
              [
                1,
                whole(world.meshes.table),
              ],
              [
                3,
                { buffer: d.rank.buffer, size: count * world.scene.capacity * 4 },
              ],
              [
                4,
                whole(s.slots),
              ],
              [
                5,
                whole(s.args),
              ],
              [
                6,
                whole(d.ids.buffer),
              ],
              [
                7,
                whole(d.counters),
              ],
              [
                8,
                { buffer: viewsBuffer, size: count * 64 },
              ],
              ...(mask
                ? [
                    [
                      9,
                      whole(ctx.buffer(mask)),
                    ],
                  ]
                : []),
            ].map(([binding, resource]) => ({ binding: binding as number, resource: resource as GPUBufferBinding })),
          }),
          draw: device.createBindGroup({
            label: label(name, 'draw'),
            layout: d.drawLayout,
            entries: [world.buffer, s.slots, d.ids.buffer].map((b, binding) => ({
              binding,
              resource: whole(b),
            })),
          }),
          view: device.createBindGroup({
            label: label(name, 'view'),
            layout: d.viewLayout,
            entries: [
              {
                binding: 0,
                resource: { buffer: viewsBuffer, size: count * 64 },
              },
              {
                binding: 1,
                resource: { buffer: d.viewIndex, size: 4 },
              },
            ],
          }),
        }
      }

      encoder.clearBuffer(s.slots)
      const n = Math.ceil(world.scene.count / WORKGROUP)
      const c = encoder.beginComputePass({
        label: label(name, 'cull'),
      })
      c.setBindGroup(0, ctx.frame)
      c.setBindGroup(1, groups.compact)
      if (n) {
        c.setPipeline(d.compact.cullViews)
        c.dispatchWorkgroups(n)
      }
      c.setPipeline(d.compact.scan)
      c.dispatchWorkgroups(1)
      if (n) {
        c.setPipeline(d.compact.scatterViews)
        c.dispatchWorkgroups(n)
      }
      c.end()

      const target = ctx.write(depth)
      const a = align(d.gpu)
      for (let v = 0; v < count; v++) {
        const pass = encoder.beginRenderPass({
          label: label(name, `view${v}`),
          colorAttachments: [],
          depthStencilAttachment: {
            view: target.createView({ dimension: '2d', baseArrayLayer: v, arrayLayerCount: 1 }),
            depthClearValue: DEPTH_CLEAR,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        })
        const bundles = groups.bundles
        if (!bundles[v]) {
          const id = label(name, `view${v}`)
          const b = d.gpu.device.createRenderBundleEncoder({
            label: id,
            colorFormats: [],
            depthStencilFormat: DEPTH_FORMAT,
          })
          b.setPipeline(d.draw)
          b.setBindGroup(BIND_GROUP.frame, ctx.frame)
          b.setBindGroup(BIND_GROUP.pass, groups.draw)
          b.setBindGroup(BIND_GROUP.material, groups.view, [v * a])
          b.setVertexBuffer(0, world.meshes.vertices)
          b.setIndexBuffer(world.meshes.indices, 'uint32')
          world.meshes.meshes.forEach((m, mesh) => m.lods.forEach((_, lod) => {
            if (!mesh)
              return
            b.setPipeline(sunProxy && m.analyticBox && lod > 0
              ? d.proxy
              : d.draw)
            const slot = v * s.n + mesh * MAX_LODS + lod
            if (s.index)
              b.setBindGroup(BIND_GROUP.draw, s.index.group, [slot * a])
            b.drawIndexedIndirect(s.args, slot * ARGS_BYTES)
          }))
          bundles[v] = b.finish({ label: id })
        }
        pass.executeBundles([bundles[v]!])
        pass.end()
      }
    },
  }
}
