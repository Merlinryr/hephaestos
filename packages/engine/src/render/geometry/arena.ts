import type { Gpu } from '../../gpu/device'
import type { Vec3 } from '../../utils/mat4'
import type { MeshGpu } from '../../wasm/layout.gen'
import { GrowBuffer } from '../../gpu/resources'
import { octEncode } from '../../utils/pack'
import { MeshGpuLayout, writeMeshGpu } from '../../wasm/layout.gen'

/** Position f32x3, octahedral normal snorm16x2, uv f16x2. */
export const VERTEX_STRIDE = 20

export const VERTEX_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: VERTEX_STRIDE,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'snorm16x2' },
    { shaderLocation: 2, offset: 16, format: 'float16x2' },
  ],
}

export const MAX_LODS = 4

/** Separate arrays, as glTF gives them. Indices are local to the mesh, one array per LOD, finest first. */
export interface MeshData {
  positions: Float32Array
  normals: Float32Array
  uvs?: Float32Array
  lods: Uint32Array[]
  /**
   * One per LOD after the first, decreasing: LOD k + 1 is used below `lodSizes[k]`.
   * Size is the bounding sphere's projected diameter as a fraction of viewport height, so it does not change with render scale.
   */
  lodSizes?: number[]
  analyticBox?: boolean
}

export interface Lod { firstIndex: number, indexCount: number }
/** A LOD switch only changes the index range (Tiny Glade note §3). Bounds are in mesh space. */
export interface Mesh {
  baseVertex: number
  vertexCount: number
  lods: Lod[]
  lodSizes: number[]
  analyticBox?: boolean
  min: Vec3
  max: Vec3
  /** AABB center and the distance to its farthest vertex. */
  sphere: [number, number, number, number]
}

export function bounds(positions: Float32Array): Pick<Mesh, 'min' | 'max' | 'sphere'> {
  if (!positions.length) {
    return {
      min: [0, 0, 0],
      max: [0, 0, 0],
      sphere: [0, 0, 0, 0],
    }
  }
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, positions[i]!)
    max[i % 3] = Math.max(max[i % 3]!, positions[i]!)
  }
  const c = [0, 1, 2].map(k => (min[k]! + max[k]!) / 2) as Vec3
  let r = 0
  for (let i = 0; i < positions.length; i += 3)
    r = Math.max(r, Math.hypot(positions[i]! - c[0], positions[i + 1]! - c[1], positions[i + 2]! - c[2]))
  return {
    min,
    max,
    sphere: [...c, r],
  }
}

const lanes = <T>(a: T[], fill: T) => [0, 1, 2, 3].map(i => a[i] ?? fill) as [T, T, T, T]

/** The MeshGpu row. Unused LOD slots repeat the last range and are never selected (size 0). */
export function meshRow(m: Mesh): MeshGpu {
  const last = m.lods.at(-1)!
  return {
    sphere: m.sphere,
    aabbMin: m.min,
    baseVertex: m.baseVertex,
    aabbMax: m.max,
    vertexCount: m.vertexCount,
    firstIndex: lanes(m.lods.map(l => l.firstIndex), last.firstIndex),
    indexCount: lanes(m.lods.map(l => l.indexCount), last.indexCount),
    // The fourth lane can never be a threshold. Mark camera proxies for depth-only views.
    lodSize: m.analyticBox
      ? [m.lodSizes[0]!, 0, 0, -1]
      : lanes(m.lodSizes, 0),
  }
}

export function packVertices({ positions, normals, uvs }: MeshData): ArrayBuffer {
  const out = new ArrayBuffer(positions.length / 3 * VERTEX_STRIDE)
  const f32 = new Float32Array(out)
  const s16 = new Int16Array(out)
  const f16 = new Float16Array(out)
  for (let i = 0; i < positions.length / 3; i++) {
    f32.set(positions.subarray(i * 3, i * 3 + 3), i * 5)
    const [x, y] = octEncode([normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!])
    s16.set([
      Math.round(x * 32767),
      Math.round(y * 32767),
    ], i * 10 + 6)
    if (uvs)
      f16.set(uvs.subarray(i * 2, i * 2 + 2), i * 10 + 8)
  }
  return out
}

/**
 * Every mesh in one vertex and one index buffer (M06 R1), and the `MeshGpu` table (bounds, LOD ranges and sizes, R3) indexed by mesh id.
 * Id 0 is no mesh: its row is zeros, so shaders clip it. CPU copies stay so a device loss re-uploads the same ids.
 */
export function createMeshArena() {
  const meshes: Mesh[] = [
    {
      baseVertex: 0,
      vertexCount: 0,
      lods: [
        { firstIndex: 0, indexCount: 0 },
      ],
      lodSizes: [],
      ...bounds(new Float32Array()),
    },
  ]
  const data: { vertices: ArrayBuffer, indices: Uint32Array }[] = [
    {
      vertices: new ArrayBuffer(0),
      indices: new Uint32Array(0),
    },
  ]
  let vertexCount = 0
  let indexCount = 0
  /** Mesh ids by name, for scene JSON and saves. */
  const names: Record<string, number> = {}
  let uploaded = 0
  let uploadedIndices = 0
  let gpu: { vertices: GrowBuffer, indices: GrowBuffer, table: GrowBuffer } | undefined
  const ready = () => {
    if (!gpu)
      throw new Error('mesh arena: not restored')
    return gpu
  }
  return {
    meshes,
    names,
    get vertices(): GPUBuffer { return ready().vertices.buffer },
    get indices(): GPUBuffer { return ready().indices.buffer },
    get table(): GPUBuffer { return ready().table.buffer },
    /** Indices of every uploaded mesh and LOD, for draws that pull them from storage. */
    get indexCount(): number { return uploadedIndices },
    /** Appends a mesh and returns its id. On the GPU after the next `sync`. */
    add(mesh: MeshData, name?: string): number {
      if (name !== undefined && name in names)
        throw new Error(`mesh arena: ${name} already exists`)
      if (mesh.analyticBox && (mesh.lods.length !== 2 || mesh.lods[1]!.length !== 18))
        throw new Error('mesh arena: analytic box requires a six-triangle second LOD')
      const sizes = mesh.lodSizes ?? []
      if (!mesh.lods.length || mesh.lods.length > MAX_LODS || mesh.lods.some(l => l.length % 3))
        throw new Error(`mesh arena: 1 to ${MAX_LODS} LODs, each a triangle list`)
      if (sizes.length !== mesh.lods.length - 1 || sizes.some((t, k) => !(t > 0) || t >= (sizes[k - 1] ?? Infinity)))
        throw new Error('mesh arena: lodSizes needs one positive, decreasing size per LOD after the first')
      const lods = mesh.lods.map((l) => {
        const lod = { firstIndex: indexCount, indexCount: l.length }
        indexCount += l.length
        return lod
      })
      const vertices = packVertices(mesh)
      meshes.push({
        baseVertex: vertexCount,
        vertexCount: vertices.byteLength / VERTEX_STRIDE,
        lods,
        lodSizes: sizes,
        analyticBox: mesh.analyticBox ?? false,
        ...bounds(mesh.positions),
      })
      vertexCount += vertices.byteLength / VERTEX_STRIDE
      const indices = new Uint32Array(indexCount - lods[0]!.firstIndex)
      let at = 0
      for (const l of mesh.lods) {
        indices.set(l, at)
        at += l.length
      }
      data.push({ vertices, indices })
      if (name !== undefined)
        names[name] = meshes.length - 1
      return meshes.length - 1
    },
    restore(g: Gpu): void {
      gpu = {
        vertices: new GrowBuffer(g, 'geometry/vertices', vertexCount * VERTEX_STRIDE, GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE),
        indices: new GrowBuffer(g, 'geometry/indices', indexCount * 4, GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE),
        table: new GrowBuffer(g, 'geometry/meshes', meshes.length * MeshGpuLayout.size, GPUBufferUsage.STORAGE),
      }
      uploaded = 0
      uploadedIndices = 0
    },
    /** Before the frame's passes record: growing replaces the buffers. */
    sync({ device }: Gpu): void {
      const b = ready()
      if (uploaded === meshes.length)
        return
      b.vertices.reserve(vertexCount * VERTEX_STRIDE)
      b.indices.reserve(indexCount * 4)
      b.table.reserve(meshes.length * MeshGpuLayout.size)
      const rows = new DataView(new ArrayBuffer((meshes.length - uploaded) * MeshGpuLayout.size))
      for (let id = uploaded; id < meshes.length; id++) {
        const m = meshes[id]!
        const { vertices, indices } = data[id]!
        if (vertices.byteLength)
          device.queue.writeBuffer(b.vertices.buffer, m.baseVertex * VERTEX_STRIDE, vertices)
        if (indices.length)
          device.queue.writeBuffer(b.indices.buffer, m.lods[0]!.firstIndex * 4, indices)
        writeMeshGpu(rows, meshRow(m), (id - uploaded) * MeshGpuLayout.size)
      }
      device.queue.writeBuffer(b.table.buffer, uploaded * MeshGpuLayout.size, rows)
      uploaded = meshes.length
      uploadedIndices = indexCount
    },
    /** LOD 0 of every uploaded mesh for `instances` slots; the vertex shader clips slots of other meshes. */
    draw(pass: GPURenderPassEncoder, instances: number, firstInstance = 0): void {
      const b = ready()
      pass.setVertexBuffer(0, b.vertices.buffer)
      pass.setIndexBuffer(b.indices.buffer, 'uint32')
      for (const { baseVertex, lods: [lod] } of meshes.slice(1, uploaded)) {
        if (lod!.indexCount)
          pass.drawIndexed(lod!.indexCount, instances, lod!.firstIndex, baseVertex, firstInstance)
      }
    },
  }
}

export type MeshArena = ReturnType<typeof createMeshArena>
