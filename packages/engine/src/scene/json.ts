import type { Transform } from '../wasm/layout.gen'
import type { Scene } from './scene'
import type { Handle } from './store'

/** One entity. mesh: id or a name from the `meshes` map; material: id or `#rrggbb` (packed RGBA8 until M07 materials); parent: index of an earlier entity. */
export interface EntityJson {
  mesh?: number | string
  material?: number | string
  flags?: number
  transform?: Partial<Transform>
  parent?: number
}

/** `#rrggbb` → RGBA8 with red in the low byte (WGSL `unpack4x8unorm`). */
export function packColor(m: number | string = 0): number {
  if (typeof m === 'number')
    return m
  const v = Number.parseInt(m.slice(1), 16)
  return ((v >>> 16 & 0xFF) | (v & 0xFF00) | (v & 0xFF) << 16 | 0xFF << 24) >>> 0
}

/** RGB tint, four-bit material slot and optional UV.y baked occlusion. */
export function surfaceColor(color: string, id: number, vertexAO = false): number {
  if (!Number.isInteger(id) || id < 0 || id >= 16)
    throw new RangeError('Material id must be 0..15')
  return (packColor(color) & 0xFFFFFF) | ((id + (vertexAO ? 16 : 0)) << 24)
}

/** Spawns the entities as one undo step. Returns their handles, in order. */
export function loadEntities(scene: Scene, entities: EntityJson[], meshes: Record<string, number> = {}): Handle[] {
  return scene.group(() => {
    const out: Handle[] = []
    for (const e of entities) {
      const mesh = typeof e.mesh === 'string'
        ? meshes[e.mesh]
        : e.mesh
      if (mesh === undefined && e.mesh !== undefined)
        throw new Error(`scene json: unknown mesh ${e.mesh}`)
      if (e.parent !== undefined && !(e.parent < out.length))
        throw new Error(`scene json: parent ${e.parent} must be an earlier entity`)
      out.push(scene.spawn({
        mesh: mesh ?? 0,
        material: packColor(e.material),
        flags: e.flags ?? 0,
        transform: {
          pos: [0, 0, 0],
          scale: 1,
          rot: [0, 0, 0, 1],
          ...e.transform,
        },
        ...(e.parent !== undefined && { parent: out[e.parent]! }),
      }))
    }
    return out
  })
}

/** Live entities, parents first, with mesh names where `meshes` has them. Materials come back as ids. */
export function saveEntities(scene: Scene, meshes: Record<string, number> = {}): EntityJson[] {
  const names = new Map(Object.entries(meshes).map(([k, v]) => [v, k]))
  const order: Handle[] = []
  const index = new Map<Handle, number>()
  const visit = (h: Handle): void => {
    if (index.has(h))
      return
    const p = scene.get(h)!.parent
    if (p !== undefined)
      visit(p)
    index.set(h, order.push(h) - 1)
  }
  scene.query().forEach(visit)
  return order.map((h) => {
    const e = scene.get(h)!
    return {
      mesh: names.get(e.mesh) ?? e.mesh,
      material: e.material,
      ...(e.flags && { flags: e.flags }),
      transform: e.transform,
      ...(e.parent !== undefined && {
        parent: index.get(e.parent)!,
      }),
    }
  })
}
