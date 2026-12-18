import type { Gpu } from '../../gpu/device'
import type { Pass, PassContext } from '../../graph/pass'
import type { SceneGpu } from '../../scene/gpu'
import { log } from '../../core/log'
import { BIND_GROUP, DEPTH_CLEAR, DEPTH_COMPARE, DEPTH_FORMAT, GBUFFER, label } from '../../gpu/conventions'
import { computePipeline, renderPipeline } from '../../gpu/pipeline'
import { buffer, GrowBuffer } from '../../gpu/resources'
import { frameLayout } from '../../graph/graph'
import { MAX_LODS, VERTEX_LAYOUT } from './arena'
import { BEVEL } from './shapes'

export const ARGS_BYTES = 20
export const SLOT_BYTES = 8
export const WORKGROUP = 64
/** A tile of 16 × 16 halves 4 times. */
const MAX_LEVELS = 5
const GBUFFER_NAMES = Object.keys(GBUFFER).map(k => `gbuffer.${k}`)

export function storage(binding: number, visibility: GPUShaderStageFlags, type: GPUBufferBindingType = 'read-only-storage'): GPUBindGroupLayoutEntry {
  return {
    binding,
    visibility,
    buffer: { type },
  }
}

let probe: (() => Promise<number[]>) | undefined
/** Debug: the visible flags of the culling created last (LOD + 1 per instance slot, 0 when culled). */
export const readCulling = (): Promise<number[]> => probe?.() ?? Promise.resolve([])

/** R9: per frame, a few frames late. `drawn` counts both passes. */
export interface CullingCounters { total: number, frustumCulled: number, occlusionCulled: number, drawn: number }
let counters: CullingCounters | undefined
export const cullingCounters = (): CullingCounters | undefined => counters

/**
 * R9: this frame's id lists for debug draws, valid after `geometry.late`. Pass p's lists start at byte p × region in
 * `slots`, `args` (`n` rows each) and `ids`.
 */
export interface CullingLists {
  n: number
  /** LOD + 1 per instance slot, 0 when culled: this frame's result. */
  visible: GPUBuffer
  slots: GPUBuffer
  args: GPUBuffer
  ids: GPUBuffer
  region: { slots: number, args: number, ids: number }
}
let lists: CullingLists | undefined
export const cullingLists = (): CullingLists | undefined => lists

export const alignUp = (n: number, a: number) => Math.ceil(n / a) * a

/**
 * M06 R4/R5, two-pass occlusion culling, as three graph passes. Both draws write the R12 G-buffer and the scene `depth`.
 * - `geometry.prepass`: compacts last frame's visible flags into one id list per (mesh, LOD) slot, then draws them to `depth`.
 * - `geometry.hzb`: reduces `depth` into `hzb`, a power-of-two `r32float` mip chain at half its size.
 * - `geometry.late`: tests every instance against the frustum and `hzb`, picks its LOD, writes the flags for next frame, then
 *   compacts and draws the newly visible ones on top of `depth`.
 * Visible flags live per instance slot, beside the instance table. Both passes share the rank list; each writes its own region of
 * the slot, args and id lists (R9 draws both after the frame).
 * R6: one `drawIndexedIndirect` per slot, its base in `firstInstance` or, without `indirect-first-instance`, in a dynamic-offset uniform.
 */
export function createGeometryCulling(world: SceneGpu): Pass[] {
  let dev: {
    gpu: Gpu
    visible: GrowBuffer
    rank: GrowBuffer
    ids: GrowBuffer
    compact: Record<'count' | 'cull' | 'scan' | 'scatter', GPUComputePipeline>
    compactLayout: GPUBindGroupLayout
    hzbLayout: GPUBindGroupLayout
    far: GPURenderPipeline
    draw: GPURenderPipeline
    drawLayout: GPUBindGroupLayout
    empty: GPUBindGroup
    slotLayout: GPUBindGroupLayout
    counters: GPUBuffer
    // Counter readback ring: a buffer is 'free' to copy into, or 'busy' while mapped.
    staging: { buffer: GPUBuffer, state: 'free' | 'busy' }[]
  } | undefined
  // Rebuilt when the slot count or a bound buffer changes.
  // `index` (one slot per dynamic offset) only without `indirect-first-instance`.
  let slots: { n: number, region: { slots: number, args: number }, slots: GPUBuffer, args: GPUBuffer, index: { buffer: GPUBuffer, group: GPUBindGroup } | undefined } | undefined
  // Per pass (0: prepass, 1: late).
  let groups: { bundles: GPURenderBundle[], key: (GPUBuffer | number)[], compact: GPUBindGroup[], draw: GPUBindGroup[] } | undefined

  function slotBuffers(gpu: Gpu, n: number) {
    if (slots?.n === n)
      return slots
    slots?.slots.destroy()
    slots?.args.destroy()
    slots?.index?.buffer.destroy()
    groups = undefined
    const align = gpu.caps.limits.minStorageBufferOffsetAlignment
    const region = {
      slots: alignUp(n * SLOT_BYTES, align),
      args: alignUp(n * ARGS_BYTES, align),
    }
    return slots = {
      n,
      region,
      slots: buffer(gpu, label('geometry', 'slots'), 2 * region.slots, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
      args: buffer(gpu, label('geometry', 'args'), 2 * region.args, GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT),
      index: gpu.caps.features.has('indirect-first-instance')
        ? undefined
        : slotIndex(gpu, n),
    }
  }

  function slotIndex(gpu: Gpu, n: number) {
    const align = gpu.caps.limits.minUniformBufferOffsetAlignment
    const index = buffer(gpu, label('geometry', 'slot-index'), n * align, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
    const data = new Uint32Array(n * align / 4)
    for (let s = 0; s < n; s++) data[s * align / 4] = s
    gpu.device.queue.writeBuffer(index, 0, data)
    return {
      buffer: index,
      group: gpu.device.createBindGroup({
        label: label('geometry', 'slot-index'),
        layout: dev!.slotLayout,
        entries: [
          {
            binding: 0,
            resource: { buffer: index, size: 4 },
          },
        ],
      }),
    }
  }

  /** `first` lists instances per slot (count or cull), then scan and scatter. A cull also binds `hzb`. */
  function compact(encoder: GPUCommandEncoder, ctx: PassContext, p: number, first: GPUComputePipeline, hzbGroup?: GPUBindGroup) {
    const d = dev!
    encoder.clearBuffer(slots!.slots, p * slots!.region.slots, slots!.region.slots)
    // shortcut: one dimension caps dispatches at 65,535 × 64 ≈ 4.2M instances; go 2D past that.
    const n = Math.ceil(world.scene.count / WORKGROUP)
    const c = encoder.beginComputePass({
      label: label('geometry', 'compact'),
    })
    c.setBindGroup(0, ctx.frame)
    c.setBindGroup(1, groups!.compact[p]!)
    if (hzbGroup)
      c.setBindGroup(2, hzbGroup)
    if (n) {
      c.setPipeline(first)
      c.dispatchWorkgroups(n)
    }
    c.setPipeline(d.compact.scan)
    c.dispatchWorkgroups(1)
    if (n) {
      c.setPipeline(d.compact.scatter)
      c.dispatchWorkgroups(n)
    }
    c.end()
  }

  /** One indirect draw per slot into the G-buffer and `depth`. */
  function draw(encoder: GPUCommandEncoder, ctx: PassContext, p: number) {
    const d = dev!
    const loadOp = p
      ? 'load'
      : 'clear'
    const s = slots!
    const pass = encoder.beginRenderPass({
      label: label('geometry', loadOp === 'clear'
        ? 'prepass'
        : 'late'),
      colorAttachments: GBUFFER_NAMES.map(name => ({
        view: ctx.write(name).createView(),
        clearValue: [0, 0, 0, 0],
        loadOp,
        storeOp: 'store' as const,
      })),
      depthStencilAttachment: {
        view: ctx.write('depth').createView(),
        depthClearValue: DEPTH_CLEAR,
        depthLoadOp: loadOp,
        depthStoreOp: 'store',
      },
    })
    const bundles = groups!.bundles
    if (!bundles[p]) {
      const id = label('geometry', loadOp === 'clear'
        ? 'prepass'
        : 'late')
      const b = d.gpu.device.createRenderBundleEncoder({
        label: id,
        colorFormats: Object.values(GBUFFER),
        depthStencilFormat: DEPTH_FORMAT,
      })
      b.setBindGroup(BIND_GROUP.frame, ctx.frame)
      b.setBindGroup(BIND_GROUP.pass, groups!.draw[p]!)
      b.setBindGroup(BIND_GROUP.material, d.empty)
      b.setVertexBuffer(0, world.meshes.vertices)
      b.setIndexBuffer(world.meshes.indices, 'uint32')
      const align = d.gpu.caps.limits.minUniformBufferOffsetAlignment
      world.meshes.meshes.forEach((m, mesh) => m.lods.forEach((_, lod) => {
        if (!mesh)
          return
        b.setPipeline(m.analyticBox && lod === 1
          ? d.far
          : d.draw)
        const slot = mesh * MAX_LODS + lod
        if (s.index)
          b.setBindGroup(BIND_GROUP.draw, s.index.group, [slot * align])
        b.drawIndexedIndirect(s.args, p * s.region.args + slot * ARGS_BYTES)
      }))
      bundles[p] = b.finish({ label: id })
    }
    pass.executeBundles([bundles[p]!])
    pass.end()
  }

  // Inside the factory: GPU* globals do not exist on the server (M24 SSR import).
  const TARGET = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
  const prepass: Pass = {
    name: 'geometry.prepass',
    kind: 'render',
    reads: [],
    writes: ['depth', ...GBUFFER_NAMES],
    resources: {
      depth: { format: DEPTH_FORMAT, usage: TARGET },
      ...Object.fromEntries(Object.entries(GBUFFER).map(([k, format]) => [
        `gbuffer.${k}`,
        { format, usage: TARGET },
      ])),
    },
    async restore(gpu) {
      const { device } = gpu
      const compactLayout = device.createBindGroupLayout({
        label: label('geometry', 'compact'),
        entries: [
          storage(0, GPUShaderStage.COMPUTE),
          storage(1, GPUShaderStage.COMPUTE),
          ...[2, 3, 4, 5, 6, 7].map(b => storage(b, GPUShaderStage.COMPUTE, 'storage')),
        ],
      })
      const drawLayout = device.createBindGroupLayout({
        label: label('geometry', 'draw'),
        entries: Array.from({
          length: world.motion ? 4 : 3,
        }, (_, b) => storage(b, b === 0 || b === 3
          ? GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
          : GPUShaderStage.VERTEX)),
      })
      const slotLayout = device.createBindGroupLayout({
        label: label('geometry', 'slot-index'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.VERTEX,
            buffer: { hasDynamicOffset: true, minBindingSize: 4 },
          },
        ],
      })
      const hzbLayout = device.createBindGroupLayout({
        label: label('geometry', 'hzb'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.COMPUTE,
            texture: { sampleType: 'unfilterable-float' },
          },
        ],
      })
      // Only `cull` reads `hzb` (group 2).
      const layout = (cull: boolean) => device.createPipelineLayout({
        label: label('geometry', 'compact'),
        bindGroupLayouts: [
          frameLayout(gpu),
          compactLayout,
          ...cull
            ? [hzbLayout]
            : [],
        ],
      })
      const entries = [
        'count',
        'cull',
        'scan',
        'scatter',
      ] as const
      const compact = await Promise.all(entries.map(entryPoint => computePipeline(gpu, {
        label: label('geometry', entryPoint),
        shader: 'geometry/compact.wgsl',
        defines: { MAX_LODS: `${MAX_LODS}u` },
        layout: layout(entryPoint === 'cull'),
        compute: { entryPoint },
      })))
      const groupsAt: GPUBindGroupLayout[] = []
      groupsAt[BIND_GROUP.frame] = frameLayout(gpu)
      groupsAt[BIND_GROUP.pass] = drawLayout
      const emptyLayout = device.createBindGroupLayout({
        label: label('geometry', 'empty'),
        entries: [],
      })
      groupsAt[BIND_GROUP.material] = emptyLayout
      // With `indirect-first-instance` the args carry each slot's base: no group 3.
      if (!gpu.caps.features.has('indirect-first-instance'))
        groupsAt[BIND_GROUP.draw] = slotLayout
      const pipeline = (far: boolean) => renderPipeline(gpu, {
        label: label('geometry', far ? 'far' : 'prepass'),
        defines: { BRICK_BEVEL: BEVEL, MOTION: world.motion },
        shader: 'geometry/prepass.wgsl',
        layout: device.createPipelineLayout({
          label: label('geometry', 'prepass'),
          bindGroupLayouts: groupsAt,
        }),
        vertex: {
          entryPoint: far ? 'boxVs' : 'vs',
          buffers: [VERTEX_LAYOUT],
        },
        fragment: {
          entryPoint: far ? 'boxFs' : 'fs',
          targets: Object.values(GBUFFER).map(format => ({ format })),
        },
        primitive: {
          cullMode: far ? 'none' : 'back',
        },
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: DEPTH_COMPARE },
      })
      const [draw, far] = await Promise.all([
        pipeline(false),
        pipeline(true),
      ])
      // `use()` restores too: the same device keeps last frame's visible flags.
      const same = dev?.gpu.device === device
      const per = (name: 'visible' | 'rank' | 'ids') => same
        ? dev![name]
        : new GrowBuffer(gpu, label('geometry', name), world.scene.capacity * 4, GPUBufferUsage.STORAGE)
      dev = {
        gpu,
        visible: per('visible'),
        rank: per('rank'),
        ids: per('ids'),
        compact: Object.fromEntries(entries.map((e, i) => [e, compact[i]!])) as NonNullable<typeof dev>['compact'],
        compactLayout,
        hzbLayout,
        draw,
        far,
        drawLayout,
        empty: device.createBindGroup({
          label: label('geometry', 'empty'),
          layout: emptyLayout,
          entries: [],
        }),
        slotLayout,
        counters: same
          ? dev!.counters
          : buffer(gpu, label('geometry', 'counters'), 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST),
        staging: same
          ? dev!.staging
          : Array.from({ length: 3 }, () => ({
              buffer: device.createBuffer({
                label: label('geometry', 'counters-read'),
                size: 16,
                usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
              }),
              state: 'free' as const,
            })),
      }
      if (!same)
        slots = undefined
      groups = undefined
    },
    record(encoder, ctx) {
      const d = dev!
      const { device } = d.gpu
      const capacity = world.scene.capacity * 4
      const idsRegion = alignUp(capacity, d.gpu.caps.limits.minStorageBufferOffsetAlignment)
      d.visible.reserve(capacity)
      d.rank.reserve(capacity)
      d.ids.reserve(2 * idsRegion)
      const meshes = world.meshes.meshes
      const s = slotBuffers(d.gpu, meshes.length * MAX_LODS)
      const key = [
        world.meshes.vertices,
        world.meshes.indices,
        world.buffer,
        world.meshes.table,
        d.visible.buffer,
        d.rank.buffer,
        d.ids.buffer,
        s.slots,
        idsRegion,
      ]
      if (!groups || key.some((b, i) => b !== groups!.key[i])) {
        type Entry = GPUBuffer | [GPUBuffer, number, number]
        const bind = (layout: GPUBindGroupLayout, buffers: Entry[]) => device.createBindGroup({
          label: label('geometry', 'lists'),
          layout,
          entries: buffers.map((b, binding) => ({
            binding,
            resource: Array.isArray(b)
              ? { buffer: b[0], offset: b[1], size: b[2] }
              : { buffer: b },
          })),
        })
        const at = (p: number) => ({
          slots: [s.slots, p * s.region.slots, s.n * SLOT_BYTES] as Entry,
          ids: [d.ids.buffer, p * idsRegion, idsRegion] as Entry,
        })
        groups = {
          bundles: [],
          key,
          compact: [0, 1].map(p => bind(d.compactLayout, [
            world.buffer,
            world.meshes.table,
            d.visible.buffer,
            d.rank.buffer,
            at(p).slots,
            [s.args, p * s.region.args, s.n * ARGS_BYTES],
            at(p).ids,
            d.counters,
          ])),
          draw: [0, 1].map(p => bind(d.drawLayout, [
            world.buffer,
            at(p).slots,
            at(p).ids,
            ...(world.previous
              ? [world.previous]
              : []),
          ])),
        }
      }
      lists = {
        n: s.n,
        visible: d.visible.buffer,
        slots: s.slots,
        args: s.args,
        ids: d.ids.buffer,
        region: { ...s.region, ids: idsRegion },
      }
      encoder.clearBuffer(d.counters)
      compact(encoder, ctx, 0, d.compact.count)
      draw(encoder, ctx, 0)
    },
  }

  let hzb: { levels: number, pipelines: Map<string, GPUComputePipeline>, layouts: Map<string, GPUBindGroupLayout> } | undefined
  let dispatches: { pipeline: GPUComputePipeline, group: GPUBindGroup, size: [number, number] }[] = []
  const hzbKey = (levels: number, fromDepth: boolean) => `${levels}${fromDepth ? 'd' : 'f'}`

  const hzbPass: Pass = {
    name: 'geometry.hzb',
    kind: 'compute',
    reads: ['depth'],
    writes: ['hzb'],
    resources: {
      hzb: {
        format: 'r32float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        scale: 0.5,
        pow2: true,
        mips: true,
      },
    },
    async restore(gpu) {
      const levels = Math.min(MAX_LEVELS, gpu.caps.limits.maxStorageTexturesPerShaderStage)
      const layouts = new Map<string, GPUBindGroupLayout>()
      const pending: [string, Promise<GPUComputePipeline>][] = []
      for (const fromDepth of [true, false]) {
        for (let k = 1; k <= levels; k++) {
          const key = hzbKey(k, fromDepth)
          const layout = gpu.device.createBindGroupLayout({
            label: label('geometry.hzb', key),
            entries: [
              {
                binding: 0,
                visibility: GPUShaderStage.COMPUTE,
                texture: {
                  sampleType: fromDepth ? 'depth' : 'unfilterable-float',
                },
              },
              ...Array.from({ length: k }, (_, i) => ({
                binding: i + 1,
                visibility: GPUShaderStage.COMPUTE,
                storageTexture: { format: 'r32float' as const, access: 'write-only' as const },
              })),
            ],
          })
          layouts.set(key, layout)
          pending.push([
            key,
            computePipeline(gpu, {
              label: label('geometry.hzb', key),
              shader: 'geometry/hzb.wgsl',
              defines: {
                FROM_DEPTH: fromDepth,
                L2: k >= 2,
                L3: k >= 3,
                L4: k >= 4,
                L5: k >= 5,
              },
              layout: gpu.device.createPipelineLayout({
                label: label('geometry.hzb', key),
                bindGroupLayouts: [
                  frameLayout(gpu),
                  layout,
                ],
              }),
              compute: { entryPoint: 'main' },
            }),
          ])
        }
      }
      const pipelines = new Map(await Promise.all(pending.map(async ([k, p]) => [k, await p] as const)))
      hzb = { levels, pipelines, layouts }
      log(`geometry.hzb: ${levels} levels per dispatch`)
    },
    // Dispatch k reduces `levels` mips from the last one written (or from depth).
    setup(ctx) {
      const h = hzb!
      const target = ctx.write('hzb')
      const depth = ctx.read('depth')
      const list: typeof dispatches = []
      for (let first = 0; first < target.mipLevelCount; first += h.levels) {
        const k = Math.min(h.levels, target.mipLevelCount - first)
        const key = hzbKey(k, first === 0)
        list.push({
          pipeline: h.pipelines.get(key)!,
          size: [
            Math.ceil(Math.max(1, target.width >> first) / 16),
            Math.ceil(Math.max(1, target.height >> first) / 16),
          ],
          group: ctx.gpu.device.createBindGroup({
            label: label('geometry.hzb', `mip${first}`),
            layout: h.layouts.get(key)!,
            entries: [
              {
                binding: 0,
                resource: first
                  ? target.createView({ baseMipLevel: first - 1, mipLevelCount: 1 })
                  : depth.createView({ aspect: 'depth-only' }),
              },
              ...Array.from({ length: k }, (_, i) => ({
                binding: i + 1,
                resource: target.createView({ baseMipLevel: first + i, mipLevelCount: 1 }),
              })),
            ],
          }),
        })
      }
      dispatches = list
    },
    record(encoder, ctx) {
      dispatches.forEach(({ pipeline, group, size }, i) => {
        // One compute pass per dispatch: a mip written here is sampled by the next.
        const c = encoder.beginComputePass({
          label: label('geometry.hzb', `dispatch${i}`),
        })
        c.setPipeline(pipeline)
        c.setBindGroup(0, ctx.frame)
        c.setBindGroup(1, group)
        c.dispatchWorkgroups(...size)
        c.end()
      })
    },
  }

  let hzbGroup: GPUBindGroup | undefined
  const late: Pass = {
    name: 'geometry.late',
    kind: 'render',
    // Writes buffers it owns (next frame's flags).
    keep: true,
    reads: ['hzb'],
    writes: ['depth', ...GBUFFER_NAMES],
    setup(ctx) {
      hzbGroup = ctx.gpu.device.createBindGroup({
        label: label('geometry', 'hzb'),
        layout: dev!.hzbLayout,
        entries: [
          {
            binding: 0,
            resource: ctx.read('hzb').createView(),
          },
        ],
      })
    },
    record(encoder, ctx) {
      const d = dev!
      compact(encoder, ctx, 1, d.compact.cull, hzbGroup)
      draw(encoder, ctx, 1)
      world.finishMotion(encoder)
      // Counters: copied into a free staging buffer, mapped once this frame is submitted (after this task).
      const read = d.staging.find(b => b.state === 'free')
      if (read) {
        read.state = 'busy'
        encoder.copyBufferToBuffer(d.counters, 0, read.buffer, 0, 16)
        setTimeout(() => read.buffer.mapAsync(GPUMapMode.READ).then(() => {
          const [total, frustumCulled, occlusionCulled, drawn] = new Uint32Array(read.buffer.getMappedRange())
          counters = {
            total: total!,
            frustumCulled: frustumCulled!,
            occlusionCulled: occlusionCulled!,
            drawn: drawn!,
          }
          read.buffer.unmap()
          read.state = 'free'
        }, () => {
          read.state = 'free'
        }))
      }
    },
  }

  probe = async () => {
    const { device } = dev!.gpu
    const bytes = world.scene.count * 4
    const out = device.createBuffer({
      label: label('debug', 'culling'),
      size: Math.max(4, bytes),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    })
    const encoder = device.createCommandEncoder()
    if (bytes)
      encoder.copyBufferToBuffer(dev!.visible.buffer, 0, out, 0, bytes)
    device.queue.submit([
      encoder.finish(),
    ])
    await out.mapAsync(GPUMapMode.READ)
    const flags = [
      ...new Uint32Array(out.getMappedRange(), 0, bytes / 4),
    ]
    out.destroy()
    return flags
  }

  return [prepass, hzbPass, late]
}
