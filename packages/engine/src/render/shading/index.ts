import type { Pass, TextureDecl } from '../../graph'
import type { SceneGpu } from '../../scene/gpu'
import type { Vec3 } from '../../utils/mat4'
import { registerShaders } from '../../gpu/shader'
import { kernel } from '../kernel'
import { createSamplePass } from '../sample-pass'
import { createShadows } from '../shadows'
import { screenGI } from './gi'
import { worldProbes } from './probes'

export interface DayKey { hour: number, sun: Vec3, sky: Vec3, power: number }
/** roughness overrides the G-buffer's per-pixel value when > 0. */
export interface Surface { tint?: Vec3, roughness?: number, metalness?: number, emission?: number, grain?: number }
export interface Lighting { materials?: Surface[], normalBias?: number, slopeBias?: number, ao?: boolean, gi?: boolean, worldGI?: 'rc' | 'probes', probeVolume?: { min: Vec3, size: Vec3 }, lightingHistory?: boolean, opaqueCopy?: boolean, hour?: number, timeline?: DayKey[], shadows?: boolean, taa?: boolean, exposure?: number, contact?: boolean, receiverMask?: boolean, cascades?: 2 | 3 | 4, resolution?: number }
/** The default sun and sky over a day; `Lighting.timeline` replaces it. */
export const DAY: DayKey[] = [
  {
    hour: 0,
    sun: [0.5, 0.6, 1],
    sky: [0.04, 0.07, 0.16],
    power: 0,
  },
  {
    hour: 6,
    sun: [1, 0.38, 0.15],
    sky: [0.45, 0.38, 0.58],
    power: 1,
  },
  {
    hour: 12,
    sun: [1, 0.93, 0.78],
    sky: [0.45, 0.77, 1.25],
    power: 4.6,
  },
  {
    hour: 17,
    sun: [1, 0.34, 0.08],
    sky: [0.22, 0.34, 0.78],
    power: 3.6,
  },
  {
    hour: 18,
    sun: [1, 0.24, 0.05],
    sky: [0.2, 0.2, 0.45],
    power: 1.6,
  },
  {
    hour: 19,
    sun: [1, 0.22, 0.09],
    sky: [0.12, 0.11, 0.26],
    power: 0,
  },
  {
    hour: 24,
    sun: [0.5, 0.6, 1],
    sky: [0.04, 0.07, 0.16],
    power: 0,
  },
]
export function sunlight(hour: number, keys = DAY) {
  const h = ((hour % 24) + 24) % 24
  const i = keys.findIndex(k => k.hour > h)
  if (i < 1)
    throw new RangeError('Timeline must cover 0 to 24')
  const a = keys[i - 1]!
  const b = keys[i]!
  const t = (h - a.hour) / (b.hour - a.hour)
  const mix = (x: number, y: number) => x + (y - x) * t
  const angle = (h - 6) * Math.PI / 12
  const dir = [
    Math.cos(angle),
    Math.sin(angle),
    0.52,
  ]
  const len = Math.hypot(...dir)
  return [
    ...dir.map(v => v / len),
    mix(a.power, b.power),
    ...a.sun.map((v, j) => mix(v, b.sun[j]!)),
    1,
    ...a.sky.map((v, j) => mix(v, b.sky[j]!)),
    1,
  ]
}

export function createDeferred(world: SceneGpu, opts: Lighting = {}): Pass[] {
  const shaders = import.meta.glob<string>([
    '../../../shaders/shading/*.wgsl',
    '../../../shaders/post/*.wgsl',
    '../../../shaders/shadows/*.wgsl',
  ], { query: '?raw', import: 'default', eager: true })
  registerShaders(Object.fromEntries(Object.entries(shaders).map(([path, code]) => [
    path.slice(3),
    code,
  ])))
  if (opts.resolution !== undefined && (!Number.isInteger(opts.resolution) || opts.resolution < 256))
    throw new RangeError('Shadow map resolution must be an integer >= 256')
  const probes = opts.worldGI
  const gi = !probes && opts.gi === true
  const ao = opts.ao ?? (gi || !!probes)
  const shadows = opts.shadows !== false
  const taa = opts.taa !== false
  if (taa)
    world.enableMotion()
  const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING
  const hdr: TextureDecl = { format: 'rgba16float', usage: usage | GPUTextureUsage.RENDER_ATTACHMENT }
  if ((opts.materials?.length ?? 0) > 16)
    throw new RangeError('At most 16 surface materials')
  const data = new Float32Array(12 + 16 * 8 + 4)
  // Per frame, so debug edits to materials show live.
  const fill = (): void => {
    for (let i = 0; i < 16; i++) {
      const mat = opts.materials?.[i]
      const offset = 12 + i * 8
      data[offset] = mat?.tint?.[0] ?? 1
      data[offset + 1] = mat?.tint?.[1] ?? 1
      data[offset + 2] = mat?.tint?.[2] ?? 1
      data[offset + 3] = mat?.grain ?? 0
      data[offset + 4] = mat?.metalness ?? (i >= 8
        ? 0.65
        : 0)
      data[offset + 5] = mat?.emission ?? (i === 15
        ? 2
        : 0)
      data[offset + 6] = mat?.roughness ?? 0
    }
  }
  const lighting = (bounce: boolean) => kernel('lighting.deferred', 'shading/light.wgsl', {
    'environment': 'buffer',
    'depth': 'depth',
    'gbuffer.normal': 'uint',
    'gbuffer.albedo': 'float',
    ...(ao
      ? { ao: 'float' as const }
      : {}),
    ...(probes
      ? { 'gi.atlas': 'float' as const, 'gi.linear': 'sampler' as const, 'gi.volume': 'buffer' as const }
      : {}),
    ...(bounce
      ? { 'gi.diffuse': 'float' as const }
      : {}),
    ...(shadows
      ? { 'sun.visibility': 'float' as const }
      : {}),
  }, {
    hdr,
    ...(bounce && !opts.lightingHistory
      ? {
          'lighting.history': { format: 'rgba16float' as const, usage, lifetime: 'history' as const },
        }
      : {}),
  }, {
    SHADOWS: shadows,
    AO: ao,
    WORLD_GI: !!probes,
    GI: bounce,
    SAVE_OPAQUE: bounce && !opts.lightingHistory,
    VIS_SLOT: 4 + Number(ao) + Number(bounce) + 3 * Number(!!probes),
    VOLUME_SLOT: 6 + Number(ao),
    LINEAR_SLOT: 5 + Number(ao),
    GI_SLOT: 4 + Number(ao),
    HDR_SLOT: 4 + Number(ao) + Number(bounce) + 3 * Number(!!probes) + Number(shadows),
    HISTORY_SLOT: 5 + Number(ao) + Number(bounce) + Number(shadows),
  })
  const deferred = lighting(gi)
  if (gi)
    deferred.low = lighting(false)
  const previous = gi
    ? data.slice()
    : undefined
  return [
    {
      name: 'lighting.environment',
      kind: 'compute',
      reads: [],
      writes: ['environment'],
      resources: {
        environment: { size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST },
      },
      record(_, ctx) {
        fill()
        data.set(sunlight(opts.hour ?? 15, opts.timeline))
        data[7] = opts.normalBias ?? 0.45
        data[11] = opts.slopeBias ?? 0.75
        // TAA history weight; `taa: false` after creation turns blending off live.
        const settled = world.edited
          ? 0
          : Math.min(1, ctx.stillFrames / 32)
        data[140] = opts.taa === false
          ? 0
          : 0.89 + 0.045 * settled
        if (previous) {
          const changed = world.edited || data.some((v, i) => i >= 12 && i < 140 && v !== previous[i])
          data[141] = Number(changed || data.subarray(0, 12).some((v, i) => Math.abs(v - previous[i]!) > 0.1))
          previous.set(data)
        }
        data.set(ctx.previousJitter, 142)
        ctx.gpu.device.queue.writeBuffer(ctx.buffer('environment'), 0, data)
      },
    },
    ...(shadows
      ? createShadows(world, opts)
      : []),
    ...(ao || gi
      ? [
          kernel('gi.gtao', 'shading/gtao.wgsl', { 'depth': 'depth', 'gbuffer.normal': 'uint' }, {
            'ao.half': { format: 'rgba16float', scale: 0.5, usage },
          }, {}, 'half'),
          kernel('gi.resolve', 'shading/ao-resolve.wgsl', { 'depth': 'depth', 'gbuffer.normal': 'uint', 'ao.half': 'float' }, {
            ao: { format: 'rgba8unorm', usage },
          }),
        ]
      : []),
    ...(probes
      ? worldProbes(world, data, probes, opts.probeVolume)
      : []),
    ...(gi
      ? screenGI(usage)
      : []),
    deferred,
    ...(opts.lightingHistory
      ? [
          kernel('lighting.history', 'shading/copy.wgsl', { hdr: 'float' }, {
            'lighting.history': { format: 'rgba16float', usage, lifetime: 'history' },
          }),
        ]
      : []),
    ...(opts.opaqueCopy
      ? [
          kernel('lighting.snapshot', 'shading/copy.wgsl', { hdr: 'float' }, {
            'hdr.opaque': { format: 'rgba16float', usage },
          }),
        ]
      : []),
    ...(taa
      ? [
          kernel('post.taa', 'post/taa.wgsl', {
            'hdr': 'float',
            'depth': 'depth',
            'gbuffer.velocity': 'float',
            'taa.history': 'float',
            'linear': 'sampler',
            'environment': 'buffer',
          }, {
            'taa.history': {
              format: 'rgba16float',
              usage,
              lifetime: 'history',
              relative: 'output',
            },
            'hdr.out': { format: 'rgba16float', usage, relative: 'output' },
          }, {}, 'output'),
        ]
      : []),
    createSamplePass({
      name: 'post.display',
      shader: 'post/display.wgsl',
      vertex: 'fullscreen',
      fragment: 'display',
      sources: [
        taa ? 'hdr.out' : 'hdr',
      ],
      defines: {
        EXPOSURE: (opts.exposure ?? 1).toFixed(5),
      },
    }),
  ]
}
