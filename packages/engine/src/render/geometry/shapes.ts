import type { Vec3 } from '../../utils/mat4'
import type { MeshData } from './arena'

type Vertex = (p: Vec3, n: Vec3, uv: [number, number]) => number

function mesh(build: (vertex: Vertex, idx: number[]) => void): MeshData {
  const p: number[] = []
  const n: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  build((pos, normal, t) => {
    p.push(...pos)
    n.push(...normal)
    uv.push(...t)
    return p.length / 3 - 1
  }, idx)
  return {
    positions: Float32Array.from(p),
    normals: Float32Array.from(n),
    uvs: Float32Array.from(uv),
    lods: [
      Uint32Array.from(idx),
    ],
  }
}

// A face of extent (ea, eb) at `offset` along normal n, in-plane axes a × b = n, CCW from outside.
function quad(vertex: Vertex, idx: number[], n: Vec3, a: Vec3, b: Vec3, offset: number, ea = 1, eb = 1): void {
  const c = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => vertex(
    [0, 1, 2].map(k => n[k]! * offset + (a[k]! * i! * ea + b[k]! * j! * eb) * 0.5) as Vec3,
    n,
    [(i! + 1) / 2, (j! + 1) / 2],
  ))
  idx.push(c[0]!, c[1]!, c[2]!, c[0]!, c[2]!, c[3]!)
}

const X: Vec3 = [1, 0, 0]
const Y: Vec3 = [0, 1, 0]
const Z: Vec3 = [0, 0, 1]
const neg = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]]
const dot = (a: Vec3, s: Vec3) => Math.abs(a[0] * s[0] + a[1] * s[1] + a[2] * s[2])

/** A box centered on the origin. */
export function box(size: Vec3 = [1, 1, 1]): MeshData {
  return mesh((vertex, idx) => {
    for (const [n, a, b] of [
      [X, Y, Z],
      [
        neg(X),
        Z,
        Y,
      ],
      [Y, Z, X],
      [
        neg(Y),
        X,
        Z,
      ],
      [Z, X, Y],
      [
        neg(Z),
        Y,
        X,
      ],
    ] as Vec3[][])
      quad(vertex, idx, n!, a!, b!, dot(n!, size) * 0.5, dot(a!, size), dot(b!, size))
  })
}

/** A unit-diameter UV sphere. */
export function sphere(rings = 16, segs = 24): MeshData {
  return mesh((vertex, idx) => {
    for (let i = 0; i <= rings; i++) {
      const t = Math.PI * i / rings
      for (let j = 0; j <= segs; j++) {
        const p = 2 * Math.PI * j / segs
        const n: Vec3 = [
          Math.sin(t) * Math.cos(p),
          Math.cos(t),
          Math.sin(t) * Math.sin(p),
        ]
        vertex(n.map(c => c * 0.5) as Vec3, n, [j / segs, i / rings])
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * (segs + 1) + j
        const b = a + segs + 1
        idx.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
  })
}

/** A unit plane in XZ, facing +y. */
export function plane(): MeshData {
  return mesh((vertex, idx) => quad(vertex, idx, Y, Z, X, 0))
}

export const BEVEL = 0.06

/** Flat faces, 45-degree edge strips and triangular corner caps. The last LOD is three inward faces. */
export function chamferedBrick(size: Vec3, threshold = 0.006): MeshData {
  const h = size.map(v => v / 2) as Vec3
  const bevel = Math.min(...h) * BEVEL
  const proxy: number[] = []
  const data = mesh((vertex, idx) => {
    const corners = new Map<number, number>()
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3
      const v = (axis + 2) % 3
      const face = (a: number, b: number, c: number): Vec3 => {
        const p: Vec3 = [0, 0, 0]
        p[axis] = a
        p[u] = b
        p[v] = c
        return p
      }
      const point = (a: number, b: number, c: number, outer: number) =>
        face(a, b, c).map((s, i) => s * (h[i]! - (i === outer
          ? 0
          : bevel))) as Vec3
      const polygon = (normal: Vec3, points: Vec3[]) => {
        const ids = points.map(p => vertex(p, normal, [p[u]!, p[v]!]))
        idx.push(ids[0]!, ids[1]!, ids[2]!)
        if (ids.length === 4)
          idx.push(ids[0]!, ids[2]!, ids[3]!)
      }
      for (const a of [-1, 1]) {
        polygon(face(a, 0, 0), [
          point(a, -a, -1, axis),
          point(a, a, -1, axis),
          point(a, a, 1, axis),
          point(a, -a, 1, axis),
        ])
        for (const b of [-1, 1]) {
          const s = a * b
          polygon(face(a, b, 0), [
            point(a, b, -s, axis),
            point(a, b, -s, u),
            point(a, b, s, u),
            point(a, b, s, axis),
          ])
          if (axis === 0) {
            for (const c of [-1, 1]) {
              const axes = s * c > 0
                ? [0, 1, 2]
                : [0, 2, 1]
              polygon([a, b, c], axes.map(i => point(a, b, c, i)))
            }
          }
        }
      }
      const corner = (b: number, c: number) => {
        const signs = face(1, b, c)
        const key = signs[0] + 2 * signs[1] + 4 * signs[2]
        if (!corners.has(key))
          corners.set(key, vertex(signs.map((s, i) => s * h[i]!) as Vec3, Z, [0, 0]))
        return corners.get(key)!
      }
      proxy.push(corner(-1, -1), corner(-1, 1), corner(1, 1), corner(-1, -1), corner(1, 1), corner(1, -1))
    }
  })
  if (threshold > 0) {
    data.lods.push(Uint32Array.from(proxy))
    data.lodSizes = [threshold]
    data.analyticBox = true
  }
  return data
}
