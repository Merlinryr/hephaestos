import type { Pass } from '../../graph'
import type { SceneGpu } from '../../scene/gpu'
import type { Lighting } from './index'
import { kernel } from '../kernel'

export function worldProbes(world: SceneGpu, data: Float32Array, mode: 'rc' | 'probes', volume?: Lighting['probeVolume']): Pass[] {
  const usage = GPUBufferUsage.STORAGE
  const cascades = mode === 'rc'
  let dirty = true
  let rebuild = true
  let rebind = true
  let last: GPUBuffer | undefined
  let instances: GPUBuffer | undefined
  let meshes: GPUBuffer | undefined
  let vertices: GPUBuffer | undefined
  let indices: GPUBuffer | undefined
  const settings = new Float32Array(12)
  if (volume) {
    if (!volume.size.every(v => Number.isFinite(v) && v > 0) || !volume.min.every(Number.isFinite))
      throw new RangeError('Invalid GI probe volume')
    settings.set(volume.min)
    settings.set(volume.size, 4)
  }
  const light = data.subarray(0, 140)
  const previous = new Float32Array(light.length)
  const lastSun = new Float32Array(12)
  const sun = light.subarray(0, 12)
  let changing = false
  let deferred = 0
  const upload: Pass = {
    name: 'gi.settings',
    kind: 'compute',
    reads: ['environment'],
    writes: ['gi.settings'],
    resources: {
      'gi.settings': { retainOnResize: true, size: settings.byteLength, usage: usage | GPUBufferUsage.COPY_DST },
    },
    record(_, ctx) {
      const buffer = ctx.buffer('gi.settings')
      rebind = last !== buffer || instances !== world.buffer || meshes !== world.meshes.table || vertices !== world.meshes.vertices || indices !== world.meshes.indices
      rebuild = rebind || world.edited
      // Direct lighting stays live. Only coalesce small consecutive daylight
      // changes. The first edit, final settled value and discontinuities bake now.
      let moved = false
      let delta = 0
      for (let i = 0; i < sun.length; i++) {
        moved ||= sun[i] !== lastSun[i]
        delta = Math.max(delta, Math.abs(sun[i]! - previous[i]!))
      }
      dirty = rebuild
      for (let i = sun.length; i < light.length && !dirty; i++)
        dirty = light[i] !== previous[i]
      const limit = ctx.gpu.tier === 'low'
        ? 2
        : 1
      if (delta > 0 && !dirty) {
        dirty = !changing || !moved || delta >= 0.01 || deferred >= limit
        if (!dirty)
          deferred++
      }
      if (dirty) {
        previous.set(light)
        deferred = 0
      }
      if (moved)
        lastSun.set(sun)
      changing = moved
      if (rebuild) {
        settings[8] = world.scene.count
        settings[9] = world.meshes.names.sphere ?? -1
        ctx.gpu.device.queue.writeBuffer(buffer, 0, settings)
        last = buffer
        instances = world.buffer
        meshes = world.meshes.table
        vertices = world.meshes.vertices
        indices = world.meshes.indices
      }
    },
  }
  // Rebind after scene.sync, including when the instance or mesh arena grows.
  function geometry(fitting: boolean): Pass {
    const name = fitting ? 'gi.volume' : 'gi.voxels'
    const pass = kernel(name, 'shading/probe-grid.wgsl', {
      'gi.settings': 'buffer',
      'instances': () => world.buffer,
      'meshes': () => world.meshes.table,
      ...(fitting
        ? {}
        : {
            'gi.volume': 'buffer' as const,
            'vertices': () => world.meshes.vertices,
            'indices': () => world.meshes.indices,
          }),
    }, {
      [name]: fitting
        ? { retainOnResize: true, size: 32, usage }
        : { retainOnResize: true, size: 96 * 64 * 96 * 4, usage: usage | GPUBufferUsage.COPY_DST },
    }, { FIT: fitting }, fitting ? 1 : 1024)
    let cached: GPUBuffer | undefined
    return {
      ...pass,
      setup: () => undefined, // Defer external bindings until after scene.sync.
      record(encoder, ctx) {
        const buffer = ctx.buffer(name)
        if (!rebuild && cached === buffer)
          return
        if (rebind || cached !== buffer)
          pass.setup!(ctx)
        pass.record(encoder, ctx)
        cached = buffer
        rebuild = true
        dirty = true
      },
    }
  }
  const fit = geometry(true)
  const voxelize = geometry(false)
  function bake(far: boolean): Pass {
    const name = far ? 'gi.far' : 'gi.probes'
    const pass = kernel(name, 'shading/probes.wgsl', {
      'environment': 'buffer',
      'gi.volume': 'buffer',
      'gi.voxels': 'buffer',
      ...(!far && cascades
        ? { 'gi.far': 'buffer' as const }
        : {}),
    }, {
      [name]: {
        retainOnResize: true,
        size: far
          ? 75 * 64 * 16
          : 600 * 48,
        usage,
      },
    }, {
      FAR: far,
      MERGE: !far && cascades,
      OUT_SLOT: !far && cascades
        ? 4
        : 3,
    }, far ? 75 : 600)
    let cached: GPUBuffer | undefined
    return {
      ...pass,
      record(encoder, ctx) {
        const buffer = ctx.buffer(name)
        if (dirty || cached !== buffer)
          pass.record(encoder, ctx)
        cached = buffer
      },
    }
  }
  const filter = kernel('gi.pack', 'shading/probe-pack.wgsl', { 'gi.probes': 'buffer', 'gi.voxels': 'buffer' }, {
    'gi.atlas': {
      format: 'rgba16float',
      size: [30, 60],
      lifetime: 'persistent',
      retainOnResize: true,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    },
  }, {}, 10)
  let atlas: GPUTexture | undefined
  const pack: Pass = {
    ...filter,
    record(encoder, ctx) {
      const current = ctx.write('gi.atlas')
      if (dirty || current !== atlas)
        filter.record(encoder, ctx)
      atlas = current
    },
  }
  return cascades
    ? [
        upload,
        fit,
        voxelize,
        bake(true),
        bake(false),
        pack,
      ]
    : [
        upload,
        fit,
        voxelize,
        bake(false),
        pack,
      ]
}
