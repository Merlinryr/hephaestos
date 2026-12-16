import type { Camera } from '../core/camera'
import type { Pass } from '../graph'
import type { Mat4, Vec3 } from '../utils/mat4'
import { cameraBasis } from '../core/camera'
import { DEPTH_FORMAT, HDR_FORMAT, label, renderPipeline, upload } from '../gpu'
import { frameLayout } from '../graph'
import { transform } from '../utils/mat4'

/** CPU + GPU lines together. 16 B header (the indirect args), then 32 B per line. */
export const LINE_CAPACITY = 1 << 17
const HEADER = 16
const WORDS = 8
export const DEBUG_LINES = 'debug.lines'
/** The graph buffer GPU passes append to (list it in reads and writes, bind it at group 3 binding 0). */
export const DEBUG_LINES_DECL = { size: HEADER + LINE_CAPACITY * WORDS * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST }

export type Color = Vec3 | string
export interface DrawOptions {
  /** sRGB, `#rrggbb` or [r, g, b] in 0..1. */
  color?: Color
  /** Seconds to keep the shape; 0 draws it for one frame. */
  duration?: number
  /** Drawn over everything, without depth test (gizmos). */
  onTop?: boolean
}

// 7-segment digits for text3d: segments a b c d e f g on a 0.6 × 1 cell.
const SEGMENTS: [number, number, number, number][] = [
  [0, 1, 0.6, 1],
  [0.6, 1, 0.6, 0.5],
  [0.6, 0.5, 0.6, 0],
  [0, 0, 0.6, 0],
  [0, 0.5, 0, 0],
  [0, 1, 0, 0.5],
  [0, 0.5, 0.6, 0.5],
]
const GLYPHS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
  '.': 'd',
}

const packed = new Map<string, number>()
function pack(c: Color = '#ffffff'): number {
  if (typeof c === 'string') {
    let v = packed.get(c)
    if (v === undefined)
      packed.set(c, v = packRgb(c))
    return v
  }
  return packRgb(c)
}
function packRgb(c: Color): number {
  const [r, g, b] = typeof c === 'string'
    ? [1, 3, 5].map(i => Number.parseInt(c.slice(i, i + 2), 16) / 255)
    : c
  // sRGB in, linear stored: lines are drawn into hdr.
  const lin = (v: number): number => Math.round(255 * (v <= 0.04045
    ? v / 12.92
    : ((v + 0.055) / 1.055) ** 2.4))
  return (lin(r!) | lin(g!) << 8 | lin(b!) << 16 | 0xFF << 24) >>> 0
}

/**
 * R4 debug draw: world-space shapes from the CPU, appended to the buffer GPU shaders also append to (R5),
 * drawn by the `debug.lines` pass with one indirect call per depth mode.
 */
export function createDebugDraw(camera: () => Camera) {
  const data = new ArrayBuffer(HEADER + LINE_CAPACITY * WORDS * 4)
  const f32 = new Float32Array(data, HEADER)
  const u32 = new Uint32Array(data, HEADER)
  const header = new Uint32Array(data, 0, 4)
  let count = 0
  let kept: { until: number, a: Vec3, b: Vec3, color: number, flags: number }[] = []
  const now = (): number => performance.now() / 1000

  const push = (a: Vec3, b: Vec3, color: number, flags: number): void => {
    if (count >= LINE_CAPACITY)
      return
    const o = count++ * WORDS
    f32.set(a, o)
    u32[o + 3] = color
    f32.set(b, o + 4)
    u32[o + 7] = flags
  }
  const line = (a: Vec3, b: Vec3, { color, duration = 0, onTop = false }: DrawOptions = {}): void => {
    const c = pack(color)
    const flags = +onTop
    if (duration > 0) {
      kept.push({
        until: now() + duration,
        a,
        b,
        color: c,
        flags,
      })
    }
    else {
      push(a, b, c, flags)
    }
  }
  const add = (p: Vec3, q: Vec3, k = 1): Vec3 => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k]
  const circle = (c: Vec3, u: Vec3, v: Vec3, r: number, o: DrawOptions, n = 32): void => {
    for (let i = 0; i < n; i++) {
      const [a0, a1] = [i, i + 1].map(k => 2 * Math.PI * k / n)
      line(add(add(c, u, Math.cos(a0!) * r), v, Math.sin(a0!) * r), add(add(c, u, Math.cos(a1!) * r), v, Math.sin(a1!) * r), o)
    }
  }

  const draw = {
    line,
    circle,
    /** Axis-aligned box from its centre and half extents. */
    box(c: Vec3, h: Vec3, o: DrawOptions = {}): void {
      const p = (i: number): Vec3 => [c[0] + (i & 1
        ? h[0]
        : -h[0]), c[1] + (i & 2
        ? h[1]
        : -h[1]), c[2] + (i & 4
        ? h[2]
        : -h[2])]
      for (const [i, j] of [
        [0, 1],
        [2, 3],
        [4, 5],
        [6, 7],
        [0, 2],
        [1, 3],
        [4, 6],
        [5, 7],
        [0, 4],
        [1, 5],
        [2, 6],
        [3, 7],
      ] as const)
        line(p(i), p(j), o)
    },
    sphere(c: Vec3, r: number, o: DrawOptions = {}): void {
      circle(c, [1, 0, 0], [0, 1, 0], r, o)
      circle(c, [0, 1, 0], [0, 0, 1], r, o)
      circle(c, [0, 0, 1], [1, 0, 0], r, o)
    },
    /** The frustum of an inverse view-projection (reverse-Z: the far plane is drawn at depth 1e-4). */
    frustum(invViewProj: Mat4, o: DrawOptions = {}): void {
      const p = (i: number): Vec3 => {
        const [x, y, z, w] = transform(invViewProj, [
          i & 1
            ? 1
            : -1,
          i & 2
            ? 1
            : -1,
          i & 4
            ? 1
            : 1e-4,
        ])
        return [x / w, y / w, z / w]
      }
      for (const [i, j] of [
        [0, 1],
        [2, 3],
        [4, 5],
        [6, 7],
        [0, 2],
        [1, 3],
        [4, 6],
        [5, 7],
        [0, 4],
        [1, 5],
        [2, 6],
        [3, 7],
      ] as const)
        line(p(i), p(j), o)
    },
    /** X red, Y green, Z blue, from a row-major 3×4 world matrix (InstanceGpu.model) or the origin. */
    axes(world: number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], size = 1, o: DrawOptions = {}): void {
      const origin: Vec3 = [world[3]!, world[7]!, world[11]!]
      for (const [k, color] of [
        [0, '#ff3020'],
        [1, '#30e040'],
        [2, '#3060ff'],
      ] as const)
        line(origin, add(origin, [world[k]!, world[4 + k]!, world[8 + k]!], size), { ...o, color })
    },
    /** Digits, '-' and '.', as camera-facing 7-segment strokes `size` metres tall, starting at p. */
    text3d(p: Vec3, text: string, size = 0.25, o: DrawOptions = {}): void {
      const { s, u } = cameraBasis(camera())
      ;[...text].forEach((ch, i) => {
        for (const seg of GLYPHS[ch] ?? '') {
          const [x0, y0, x1, y1] = SEGMENTS['abcdefg'.indexOf(seg)]!
          const at = (x: number, y: number): Vec3 => add(add(p, s, (x + i * 0.9) * size), u, y * size)
          line(at(x0, y0), at(x1, y1), o)
        }
      })
    },
  }

  let pipelines: GPURenderPipeline[] = []
  let layout: GPUBindGroupLayout | undefined
  let group: GPUBindGroup | undefined
  let bound: GPUBuffer | undefined
  const pass: Pass = {
    name: 'debug.lines',
    kind: 'render',
    reads: [DEBUG_LINES, 'depth'],
    writes: ['hdr'],
    resources: { [DEBUG_LINES]: DEBUG_LINES_DECL },
    async restore(gpu) {
      bound = undefined
      layout = gpu.device.createBindGroupLayout({
        label: label('debug.lines', 'lines'),
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.VERTEX,
            buffer: { type: 'read-only-storage' },
          },
        ],
      })
      pipelines = await Promise.all(['0u', '1u'].map(onTop => renderPipeline(gpu, {
        label: label('debug.lines', `pipeline.${onTop}`),
        shader: 'debug/lines.wgsl',
        defines: { ON_TOP: onTop },
        layout: gpu.device.createPipelineLayout({
          label: label('debug.lines', 'layout'),
          bindGroupLayouts: [
            frameLayout(gpu),
            layout!,
          ],
        }),
        vertex: { entryPoint: 'vs' },
        fragment: {
          entryPoint: 'fs',
          targets: [
            { format: HDR_FORMAT },
          ],
        },
        primitive: { topology: 'line-list' },
        depthStencil: {
          format: DEPTH_FORMAT,
          depthWriteEnabled: false,
          depthCompare: onTop === '1u'
            ? 'always'
            : 'greater-equal',
        },
      })))
    },
    record(encoder, ctx) {
      const buf = ctx.buffer(DEBUG_LINES)
      if (bound !== buf) {
        bound = buf
        group = ctx.gpu.device.createBindGroup({
          layout: layout!,
          entries: [
            {
              binding: 0,
              resource: { buffer: buf },
            },
          ],
        })
      }
      const t = now()
      kept = kept.filter(k => k.until > t)
      for (const k of kept) push(k.a, k.b, k.color, k.flags)
      header.set([2, count, 0, 0])
      upload(ctx.gpu, buf, new Uint8Array(data, 0, HEADER + count * WORDS * 4))
      count = 0
      const p = encoder.beginRenderPass({
        label: label('debug.lines', 'pass'),
        colorAttachments: [
          {
            view: ctx.write('hdr').createView(),
            loadOp: 'load',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: ctx.read('depth').createView(),
          depthReadOnly: true,
        },
      })
      p.setBindGroup(0, ctx.frame)
      p.setBindGroup(1, group!)
      for (const pipeline of pipelines) {
        p.setPipeline(pipeline)
        p.drawIndirect(buf, 0)
      }
      p.end()
    },
  }
  return { ...draw, pass }
}

export type DebugDraw = ReturnType<typeof createDebugDraw>

/** A CPU-only pass that draws lines while the frame records, ordered before `debug.lines` uploads them. */
export function cpuLinesPass(name: string, record: () => void): Pass {
  return {
    name,
    kind: 'compute',
    reads: [DEBUG_LINES],
    writes: [DEBUG_LINES],
    resources: { [DEBUG_LINES]: DEBUG_LINES_DECL },
    record,
  }
}
