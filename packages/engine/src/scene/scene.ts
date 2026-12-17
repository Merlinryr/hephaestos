import type { Transform } from '../wasm/layout.gen'
import { InstanceGpuLayout as IL, readTransform, TransformLayout as TL, writeTransform } from '../wasm/layout.gen'
import { updateWorld } from './hierarchy'
import { History } from './history'
import { ALIVE, FLAGS, handleOf, I, ID, indexOf, MATERIAL, MESH, NONE, Store } from './store'

export interface SpawnDesc {
  transform?: Transform
  /** Must already be live. A child is despawned with its parent. */
  parent?: number
  mesh?: number
  material?: number
  /** User flags. Bit 0 is reserved (`ALIVE`). */
  flags?: number
}

export interface Instance {
  transform: Transform
  /** World matrix rows (`InstanceGpu.model`) as of the last update(). */
  world: number[]
  parent: number | undefined
  mesh: number
  material: number
  flags: number
}

export interface SceneOptions {
  capacity?: number
  /** Undo ring size, in slot edits. */
  undo?: number
}

const IDENTITY: Transform = {
  pos: [0, 0, 0],
  scale: 1,
  rot: [0, 0, 0, 1],
}

export class Scene {
  readonly store: Store
  private history: History
  private step = 0
  private pass = 0
  private depth = 0

  constructor({ capacity = 1024, undo = 1 << 14 }: SceneOptions = {}) {
    this.store = new Store(capacity)
    this.history = new History(undo)
  }

  get count(): number {
    return this.store.count
  }

  get capacity(): number {
    return this.store.capacity
  }

  /** True for a live handle; never throws. */
  valid(handle: number): boolean {
    const i = indexOf(handle)
    return this.store.alive(i) && this.store.gen[i] === handle >>> 24
  }

  /** Opens one undo step that spans calls (and frames: a gizmo drag). Always pair with end(); group(fn) is the safe form. */
  begin(): void {
    if (this.depth++ === 0)
      this.step++
  }

  end(): void {
    this.depth = Math.max(0, this.depth - 1)
  }

  /** Every edit inside fn is one undo step (a scene load). */
  group<R>(fn: () => R): R {
    this.begin()
    try {
      return fn()
    }
    finally {
      this.end()
    }
  }

  spawn({ transform = IDENTITY, parent, mesh = 0, material = 0, flags = 0 }: SpawnDesc = {}): number {
    const p = parent === undefined || this.index(parent) < 0
      ? NONE
      : parent
    const s = this.store
    this.next()
    return this.edit(s.alloc(), (i) => {
      const h = handleOf(i, s.gen[i]!)
      writeTransform(new DataView(s.local.buffer), transform, i * TL.size)
      const w = i * I
      s.worldU[w + MESH] = mesh
      s.worldU[w + MATERIAL] = material
      s.worldU[w + FLAGS] = flags | ALIVE
      s.worldU[w + ID] = h
      s.parent[i] = p
      s.markStale(i)
      s.link(i)
      return h
    })
  }

  despawn(handle: number): void {
    const root = this.index(handle)
    if (root < 0)
      return
    const s = this.store
    const doomed = new Set([root])
    const list = [root]
    // shortcut: scans the order tail even for a leaf (O(n) per despawn); add child lists if mass despawns get slow.
    for (let k = s.orderPos[root]! + 1; k < s.orderLen; k++) {
      const i = s.order[k]!
      if (i !== NONE && s.parent[i] !== NONE && doomed.has(indexOf(s.parent[i]!))) {
        doomed.add(i)
        list.push(i)
      }
    }
    this.next()
    for (let k = list.length - 1; k >= 0; k--)
      this.edit(list[k]!, i => s.kill(i))
  }

  setTransform(handle: number, t: Transform): void {
    const i = this.index(handle)
    if (i < 0)
      return
    this.next()
    this.edit(i, () => {
      writeTransform(new DataView(this.store.local.buffer), t, i * TL.size)
      this.store.markStale(i)
    })
  }

  /** The packed material word: colour and surface id (`surfaceColor`). */
  setMaterial(handle: number, material: number): void {
    const i = this.index(handle)
    if (i < 0)
      return
    this.next()
    this.edit(i, () => {
      this.store.worldU[i * I + MATERIAL] = material
      this.store.markStale(i)
    })
  }

  get(handle: number): Instance | undefined {
    const i = this.index(handle)
    if (i < 0)
      return undefined
    const s = this.store
    const w = i * I
    return {
      transform: readTransform(new DataView(s.local.buffer), i * TL.size),
      world: Array.from(s.world.subarray(w, w + 12)),
      parent: s.parent[i] === NONE
        ? undefined
        : s.parent[i],
      mesh: s.worldU[w + MESH]!,
      material: s.worldU[w + MATERIAL]!,
      flags: s.worldU[w + FLAGS]! & ~ALIVE,
    }
  }

  /** Live handles whose flags contain every bit of `flags`. */
  query(flags = 0): number[] {
    const s = this.store
    const mask = flags | ALIVE
    const out: number[] = []
    for (let i = 0; i < s.count; i++) {
      if ((s.worldU[i * I + FLAGS]! & mask) === mask)
        out.push(handleOf(i, s.gen[i]!))
    }
    return out
  }

  /** Propagates transforms to world matrices. Returns how many were rewritten. */
  update(): number {
    return updateWorld(this.store, ++this.pass)
  }

  /** Writes only the changed `InstanceGpu` ranges, straight from the table. `buffer` must hold `store.capacity` instances. */
  upload(queue: GPUQueue, buffer: GPUBuffer): number[] {
    const r = this.store.takeDirty()
    for (let k = 0; k < r.length; k += 2)
      queue.writeBuffer(buffer, r[k]! * IL.size, this.store.world.buffer, r[k]! * IL.size, r[k + 1]! * IL.size)
    return r
  }

  undo(): boolean {
    return this.history.undo((i, snap) => this.store.restore(i, snap))
  }

  redo(): boolean {
    return this.history.redo((i, snap) => this.store.restore(i, snap))
  }

  // Each call is its own undo step unless a group is open.
  private next(): void {
    if (!this.depth)
      this.step++
  }

  private edit<R>(i: number, fn: (i: number) => R): R {
    const before = this.store.snapshot(i)
    const r = fn(i)
    this.history.push({
      step: this.step,
      index: i,
      before,
      after: this.store.snapshot(i),
    })
    return r
  }

  /** Slot of a live handle, else -1. A stale handle throws in dev. */
  private index(handle: number): number {
    const i = indexOf(handle)
    if (this.store.alive(i) && this.store.gen[i] === handle >>> 24)
      return i
    if (import.meta.env.DEV)
      throw new Error(`stale handle ${handle}`)
    return -1
  }
}
