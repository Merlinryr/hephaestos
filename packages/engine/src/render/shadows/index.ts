import type { SceneGpu } from '../../scene/gpu'
import type { Lighting } from '../shading'
import { createGeometryViews } from '../geometry/views'
import { kernel } from '../kernel'

export function createShadows(world: SceneGpu, opts: Lighting) {
  const count = opts.cascades ?? 3
  const size = opts.resolution ?? 1024
  const usage = GPUBufferUsage.STORAGE
  const flags = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING
  // shortcut: the mask only knows on-screen receivers, so GI (M09) reads unmasked maps; M09/M13 add their receivers to it.
  const mask = opts.receiverMask !== false && !opts.gi
  const fit = { CASCADE_COUNT: count, MAP_SIZE: size }
  return [
    kernel('shadow.range', 'shadows/range.wgsl', { depth: 'depth' }, {
      'sun.range': { size: 8, usage: usage | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC },
    }),
    kernel('shadow.fit', 'shadows/fit.wgsl', { 'sun.range': 'buffer', 'environment': 'buffer' }, {
      'sun.views': { size: 64 * count, usage },
    }, fit, 'single'),
    ...(mask
      ? [
          kernel('shadow.receivers', 'shadows/receivers.wgsl', { 'depth': 'depth', 'sun.views': 'buffer' }, {
            'sun.mask': { size: 512, usage: usage | GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST },
          }, fit),
        ]
      : []),
    createGeometryViews(world, {
      ...(mask
        ? { mask: 'sun.mask' }
        : {}),
      sunProxy: true,
      name: 'shadow.maps',
      views: 'sun.views',
      count,
      depth: 'sun.maps',
      size: [size, size],
    }),
    kernel('shadow.resolve', 'shadows/resolve.wgsl', {
      'environment': 'buffer',
      'depth': 'depth',
      'gbuffer.normal': 'uint',
      'gbuffer.velocity': 'float',
      'sun.views': 'buffer',
      'sun.maps': 'array',
      'sun.history': 'float',
      'nearest': 'nearest',
    }, {
      'sun.visibility': { format: 'rgba8unorm', usage: flags },
      'sun.history': { format: 'rgba16float', usage: flags, lifetime: 'history' },
    }, { ...fit, WORLD_GI: !!opts.worldGI, CONTACT: opts.contact !== false }),
  ]
}
