import type { MeshArena, MeshData } from '../render/geometry/arena'
import { box, plane, sphere } from '../render/geometry/shapes'

/** Unit box, sphere (d = 1) and plane (XZ): the debug scenes' meshes, by name. */
export function primitives(): Record<string, MeshData> {
  return {
    box: box(),
    sphere: sphere(),
    plane: plane(),
  }
}

/** Adds the primitives to the arena once, named as in `primitives()`. */
export function addPrimitives(arena: MeshArena): void {
  if (arena.names.box === undefined)
    Object.entries(primitives()).forEach(([name, m]) => arena.add(m, name))
}
