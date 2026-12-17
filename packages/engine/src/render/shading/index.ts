import type { Pass, TextureDecl } from '../../graph'
import type { SceneGpu } from '../../scene/gpu'
import type { Vec3 } from '../../utils/mat4'
import { registerShaders } from '../../gpu/shader'
import { kernel } from '../kernel'
import { createSamplePass } from '../sample-pass'
import { createShadows } from '../shadows'

export interface DayKey { hour: number, sun: Vec3, sky: Vec3, power: number }
/** roughness overrides the G-buffer's per-pixel value when > 0. */
export interface Surface { tint?: Vec3, roughness?: number, metalness?: number, emission?: number, grain?: number }
export interface Lighting { materials?: Surface[], normalBias?: number, slopeBias?: number, ao?: boolean, gi?: boolean, lightingHistory?: boolean, opaqueCopy?: boolean, hour?: number, timeline?: DayKey[], shadows?: boolean, taa?: boolean, exposure?: number, contact?: boolean, receiverMask?: boolean, cascades?: 2 | 3 | 4, resolution?: number }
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
  registerShaders(Object.fromEntries(Object.entries(import.meta.glob<string>('../../../shaders/{shading,post,shadows}/*.wgsl', { query: '?raw', import: 'default', eager: true })).map(([path, code]) => [
    path.slice(3),
    code,
  ])))
  if (opts.resolution !== undefined && (!Number.isInteger(opts.resolution) || opts.resolution < 256))
    throw new RangeError('Shadow map resolution must be an integer >= 256')
  const ao = opts.ao === true
  const gi = opts.gi === true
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
      data.set([
        ...(mat?.tint ?? [1, 1, 1]),
        mat?.grain ?? 0,
      ], 12 + i * 8)
      data.set([
        mat?.metalness ?? (i >= 8
          ? 0.65
          : 0),
        mat?.emission ?? (i === 15
          ? 2
          : 0),
        mat?.roughness ?? 0,
        0,
      ], 16 + i * 8)
    }
  }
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
        data[140] = opts.taa === false
          ? 0
          : 0.87
        ctx.gpu.device.queue.writeBuffer(ctx.buffer('environment'), 0, data)
      },
    },
    ...(shadows
      ? createShadows(world, opts)
      : []),
    kernel('lighting.deferred', 'shading/light.wgsl', {
      'environment': 'buffer',
      'depth': 'depth',
      'gbuffer.normal': 'uint',
      'gbuffer.albedo': 'float',
      ...(ao
        ? { ao: 'float' as const }
        : {}),
      ...(gi
        ? { 'gi.diffuse': 'float' as const }
        : {}),
      ...(shadows
        ? { 'sun.visibility': 'float' as const }
        : {}),
    }, { hdr }, {
      SHADOWS: shadows,
      AO: ao,
      GI: gi,
      VIS_SLOT: 4 + Number(ao) + Number(gi),
      GI_SLOT: 4 + Number(ao),
      HDR_SLOT: 4 + Number(ao) + Number(gi) + Number(shadows),
    }),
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
