import type { Vec3 } from '../utils/mat4'

/** Built-in mesh ids (`InstanceGpu.mesh`). 0 is no mesh. */
export const MESH = { box: 1, sphere: 2, plane: 3 } as const
export type MeshName = keyof typeof MESH

/** Interleaved vertex: position xyz, normal xyz (f32), mesh id (u32). */
export const VERTEX_STRIDE = 28

/** Unit box, sphere (d = 1) and plane (XZ), in one vertex and one index buffer. Each vertex carries its mesh id. */
export function primitives(): { vertices: ArrayBuffer, indices: Uint32Array<ArrayBuffer> } {
  const v: number[] = []
  const mesh: number[] = []
  const idx: number[] = []
  const vertex = (p: Vec3, n: Vec3, m: number): number => {
    mesh.push(m)
    v.push(...p, ...n, 0)
    return mesh.length - 1
  }
  // A unit face at `offset` along normal n, in-plane axes a × b = n, CCW from outside.
  const quad = (n: Vec3, a: Vec3, b: Vec3, m: number, offset: number): void => {
    const c = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([i, j]) => vertex(
      [0, 1, 2].map(k => n[k]! * offset + (a[k]! * i! + b[k]! * j!) * 0.5) as Vec3,
      n,
      m,
    ))
    idx.push(c[0]!, c[1]!, c[2]!, c[0]!, c[2]!, c[3]!)
  }
  const X: Vec3 = [1, 0, 0]
  const Y: Vec3 = [0, 1, 0]
  const Z: Vec3 = [0, 0, 1]
  const neg = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]]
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
    quad(n!, a!, b!, MESH.box, 0.5)

  const rings = 16
  const segs = 24
  const base = mesh.length
  for (let i = 0; i <= rings; i++) {
    const t = Math.PI * i / rings
    for (let j = 0; j <= segs; j++) {
      const p = 2 * Math.PI * j / segs
      const n: Vec3 = [
        Math.sin(t) * Math.cos(p),
        Math.cos(t),
        Math.sin(t) * Math.sin(p),
      ]
      vertex(n.map(c => c * 0.5) as Vec3, n, MESH.sphere)
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = base + i * (segs + 1) + j
      const b = a + segs + 1
      idx.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }

  quad(Y, Z, X, MESH.plane, 0)

  const vertices = new ArrayBuffer(mesh.length * VERTEX_STRIDE)
  const f32 = new Float32Array(vertices)
  const u32 = new Uint32Array(vertices)
  f32.set(v)
  mesh.forEach((m, i) => u32[i * 7 + 6] = m)
  return {
    vertices,
    indices: Uint32Array.from(idx),
  }
}
