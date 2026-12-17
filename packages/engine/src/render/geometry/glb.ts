import type { MeshData } from './arena'

interface Glb {
  asset: { version: string }
  extensionsUsed?: string[]
  extensionsRequired?: string[]
  animations?: unknown[]
  skins?: unknown[]
  buffers: { uri?: string, byteLength: number }[]
  bufferViews: { buffer: number, byteOffset?: number, byteLength: number, byteStride?: number }[]
  accessors: { bufferView: number, byteOffset?: number, count: number, type: string, componentType: number, normalized?: boolean, sparse?: unknown }[]
  materials?: { name?: string }[]
  meshes: {
    name?: string
    primitives: {
      attributes: { POSITION: number, NORMAL: number, TEXCOORD_0?: number }
      indices?: number
      mode?: number
      material?: number
      targets?: unknown[]
    }[]
  }[]
}

function check(ok: unknown, what: string): asserts ok {
  if (!ok)
    throw new Error(`glb: invalid or unsupported ${what}`)
}

const uint = (n: number) => Number.isSafeInteger(n) && n >= 0

/** Mesh-local geometry only. The caller supplies node transforms and resolves material names to scene ids. */
export function parseGlb(bytes: ArrayBuffer, resolve: (name: string | undefined) => number) {
  const data = new DataView(bytes)
  const word = (offset: number) => data.getUint32(offset, true)
  check(bytes.byteLength >= 28 && word(0) === 0x46546C67 && word(4) === 2 && word(8) === bytes.byteLength, 'header')
  const bin = 28 + word(12)
  check(bin % 4 === 0 && bin <= bytes.byteLength && word(16) === 0x4E4F534A && word(bin - 4) === 0x004E4942 && bin + word(bin - 8) === bytes.byteLength, 'chunks')
  const doc: Glb = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, word(12))))
  const extensions = [
    ...doc.extensionsUsed ?? [],
    ...doc.extensionsRequired ?? [],
  ]
  check(doc.asset?.version === '2.0' && !doc.animations?.length && !doc.skins?.length && extensions.every(e => e === 'KHR_mesh_quantization'), 'asset')
  const buffer = doc.buffers?.[0]
  check(buffer && doc.buffers.length === 1 && buffer.uri === undefined && uint(buffer.byteLength) && buffer.byteLength <= bytes.byteLength - bin, 'buffer')

  function accessor(id: number, kind: 'POSITION' | 'NORMAL' | 'TEXCOORD_0' | 'indices') {
    const a = doc.accessors[id]
    const indices = kind === 'indices'
    const uv = kind === 'TEXCOORD_0'
    const width = indices
      ? 1
      : uv ? 2 : 3
    check(a && !a.sparse && a.type === (indices
      ? 'SCALAR'
      : `VEC${width}`) && uint(a.count) && a.count, kind)
    const v = doc.bufferViews[a.bufferView]
    const t = a.componentType
    const signed = t === 5120 || t === 5122
    const unsigned = t === 5121 || t === 5123
    const quantized = extensions.length && (signed || unsigned) && (kind !== 'NORMAL' || (signed && a.normalized))
    check(indices
      ? !a.normalized && (unsigned || t === 5125)
      : (t === 5126 && !a.normalized) || (uv && unsigned && a.normalized) || quantized, kind)
    const size = t <= 5121
      ? 1
      : t <= 5123
        ? 2
        : 4
    check(v && v.buffer === 0, 'bufferView')
    const start = v.byteOffset ?? 0
    const offset = a.byteOffset ?? 0
    const stride = v.byteStride ?? width * size
    check(uint(start) && uint(v.byteLength) && start + v.byteLength <= buffer!.byteLength
      && uint(offset) && uint(stride) && stride >= width * size && (start + offset) % size === 0 && stride % size === 0
      && offset + (a.count - 1) * stride + width * size <= v.byteLength, 'accessor range')
    const src = new DataView(bytes, bin + start, v.byteLength)
    const read = [
      src.getInt8,
      src.getUint8,
      src.getInt16,
      src.getUint16,
      undefined,
      src.getUint32,
      src.getFloat32,
    ][t - 5120]!
    const scale = 2 ** (size * 8 - Number(signed)) - 1
    const out = indices
      ? new Uint32Array(a.count)
      : new Float32Array(a.count * width)
    for (let i = 0; i < a.count; i++) {
      for (let j = 0; j < width; j++) {
        const value = read.call(src, offset + i * stride + j * size, true)
        check(Number.isFinite(value), kind)
        out[i * width + j] = a.normalized
          ? Math.max(-1, value / scale)
          : value
      }
    }
    return out
  }

  return doc.meshes.flatMap((m, mesh) => m.primitives.map((p, primitive) => {
    check((p.mode ?? 4) === 4 && !p.targets, 'primitive')
    const attr = p.attributes
    const positions = accessor(attr.POSITION, 'POSITION') as Float32Array
    const normals = accessor(attr.NORMAL, 'NORMAL') as Float32Array
    const count = positions.length / 3
    const indices = p.indices === undefined
      ? Uint32Array.from({ length: count }, (_, i) => i)
      : accessor(p.indices, 'indices') as Uint32Array
    check(normals.length === positions.length && indices.length % 3 === 0 && indices.every(i => i < count), 'triangles')
    const geometry: MeshData = {
      positions,
      normals,
      lods: [indices],
    }
    if (attr.TEXCOORD_0 !== undefined) {
      geometry.uvs = accessor(attr.TEXCOORD_0, 'TEXCOORD_0') as Float32Array
      check(geometry.uvs.length === count * 2, 'uv count')
    }
    const mat = p.material === undefined
      ? undefined
      : doc.materials?.[p.material]
    check(p.material === undefined || mat, 'material')
    return {
      mesh,
      primitive,
      name: m.name,
      geometry,
      material: resolve(mat?.name),
    }
  }))
}
