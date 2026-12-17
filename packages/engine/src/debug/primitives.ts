import type { MeshArena, MeshData } from '../render/geometry/arena'
import type { Vec3 } from '../utils/mat4'

/** Built-in mesh ids (`InstanceGpu.mesh`), the first meshes of the arena. 0 is no mesh. */
export const MESH = { box: 1, sphere: 2, plane: 3 } as const
export type MeshName = keyof typeof MESH

function mesh(build: (vertex: (p: Vec3, n: Vec3, uv: [number, number]) => number, idx: number[]) => void): MeshData {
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

// A unit face at `offset` along normal n, in-plane axes a × b = n, CCW from outside.
function quad(vertex: (p: Vec3, n: Vec3, uv: [number, number]) => number, idx: number[], n: Vec3, a: Vec3, b: Vec3, offset: number): void {
  const c = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => vertex(
    [0, 1, 2].map(k => n[k]! * offset + (a[k]! * i! + b[k]! * j!) * 0.5) as Vec3,
    n,
    [(i! + 1) / 2, (j! + 1) / 2],
  ))
  idx.push(c[0]!, c[1]!, c[2]!, c[0]!, c[2]!, c[3]!)
}

const X: Vec3 = [1, 0, 0]
const Y: Vec3 = [0, 1, 0]
const Z: Vec3 = [0, 0, 1]
const neg = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]]

/** Unit box, sphere (d = 1) and plane (XZ), in `MESH` order. */
export function primitives(): MeshData[] {
  const box = mesh((vertex, idx) => {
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
      quad(vertex, idx, n!, a!, b!, 0.5)
  })
  const sphere = mesh((vertex, idx) => {
    const rings = 16
    const segs = 24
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
  const plane = mesh((vertex, idx) => quad(vertex, idx, Y, Z, X, 0))
  return [box, sphere, plane]
}

const seeded = new WeakSet<MeshArena>()

/** Adds the primitives to an empty arena once, so their ids are `MESH`. */
export function addPrimitives(arena: MeshArena): void {
  if (seeded.has(arena))
    return
  seeded.add(arena)
  primitives().forEach((m, i) => {
    if (arena.add(m) !== Object.values(MESH)[i])
      throw new Error('primitives: the arena must start empty')
  })
}
