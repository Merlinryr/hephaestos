import type { Gpu } from '../../gpu/device'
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

/** Separate arrays, as glTF gives them. Indices are local to the mesh, one array per LOD, finest first. */
export interface MeshData {
  positions: Float32Array
  normals: Float32Array
  uvs?: Float32Array
  lods: Uint32Array[]
}

export interface Lod { firstIndex: number, indexCount: number }
/** A LOD switch only changes the index range (Tiny Glade note §3). */
export interface Mesh { baseVertex: number, vertexCount: number, lods: Lod[] }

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
 * Every mesh in one vertex and one index buffer (M06 R1), and the `MeshGpu` table (LOD 0 ranges) indexed by mesh id.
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
    get vertices(): GPUBuffer { return ready().vertices.buffer },
    get indices(): GPUBuffer { return ready().indices.buffer },
    get table(): GPUBuffer { return ready().table.buffer },
    /** Indices of every uploaded mesh and LOD, for draws that pull them from storage. */
    get indexCount(): number { return uploadedIndices },
    /** Appends a mesh and returns its id. On the GPU after the next `sync`. */
    add(mesh: MeshData): number {
      if (!mesh.lods.length || mesh.lods.some(l => l.length % 3))
        throw new Error('mesh arena: LODs must be triangle lists')
      const lods = mesh.lods.map((l) => {
        const lod = { firstIndex: indexCount, indexCount: l.length }
        indexCount += l.length
        return lod
      })
      const vertices = packVertices(mesh)
      meshes.push({ baseVertex: vertexCount, vertexCount: vertices.byteLength / VERTEX_STRIDE, lods })
      vertexCount += vertices.byteLength / VERTEX_STRIDE
      const indices = new Uint32Array(indexCount - lods[0]!.firstIndex)
      let at = 0
      for (const l of mesh.lods) {
        indices.set(l, at)
        at += l.length
      }
      data.push({ vertices, indices })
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
        writeMeshGpu(rows, { baseVertex: m.baseVertex, vertexCount: m.vertexCount, ...m.lods[0]! }, (id - uploaded) * MeshGpuLayout.size)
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
