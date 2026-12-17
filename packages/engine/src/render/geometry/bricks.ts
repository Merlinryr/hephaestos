import type { Scene } from '../../scene/scene'
import type { Handle } from '../../scene/store'
import type { Vec3 } from '../../utils/mat4'
import type { MeshArena } from './arena'
import { BrickLayout, OpeningLayout, readBrick, WallInLayout, WallPointLayout, writeOpening, writeWallIn, writeWallPoint } from '../../wasm/layout.gen'
import { chamferedBrick } from './shapes'

/** One wall for the `procgen_bricks` job (M06 R10), along a polyline in xz at y = 0. */
export interface WallDesc {
  points: [number, number][]
  /** Along-wall distance from the first point (start, end) and height (bottom, top). */
  openings?: { start: number, end: number, bottom: number, top: number }[]
  height: number
  /** Pitch, mortar included. */
  brick?: Vec3
  seed?: number
  /** 0 to 1. */
  jitter?: number
  materials?: number
}

export const BRICK: Vec3 = [0.25, 0.125, 0.12]
const MORTAR = 0.01

export function wallInput({ points, openings = [], height, brick = BRICK, seed = 0, jitter = 1, materials = 6 }: WallDesc): ArrayBuffer {
  const at = WallInLayout.size + points.length * WallPointLayout.size
  const dv = new DataView(new ArrayBuffer(at + openings.length * OpeningLayout.size))
  writeWallIn(dv, {
    brick,
    seed,
    height,
    jitter,
    materials,
    pointCount: points.length,
    openingCount: openings.length,
  })
  points.forEach(([x, z], i) => writeWallPoint(dv, { x, z }, WallInLayout.size + i * WallPointLayout.size))
  openings.forEach((o, i) => writeOpening(dv, o, at + i * OpeningLayout.size))
  return dv.buffer
}

/** The full and half brick meshes (`Brick.variant` 0 and 1) of a pitch, less the mortar joint. Added once per pitch. */
export function brickMeshes(arena: MeshArena, [x, y, z]: Vec3 = BRICK): [number, number] {
  const name = `brick ${x}×${y}×${z}`
  return [
    arena.names[name] ?? arena.add(chamferedBrick([x - MORTAR, y - MORTAR, z]), name),
    arena.names[`${name} half`] ?? arena.add(chamferedBrick([x / 2 - MORTAR, y - MORTAR, z]), `${name} half`),
  ]
}

/** One root instance per `Brick` of the job's output, as one undo step. `palette` maps `Brick.material` to an instance material. */
export function spawnBricks(scene: Scene, output: ArrayBuffer, meshes: [number, number], palette: number[]): Handle[] {
  const dv = new DataView(output)
  return scene.group(() => Array.from({ length: output.byteLength / BrickLayout.size }, (_, i) => {
    const b = readBrick(dv, i * BrickLayout.size)
    return scene.spawn({
      transform: {
        pos: b.pos,
        rot: [
          0,
          Math.sin(b.yaw / 2),
          0,
          Math.cos(b.yaw / 2),
        ],
        scale: b.scale,
      },
      mesh: meshes[b.variant]!,
      material: palette[b.material % palette.length]!,
    })
  }))
}
