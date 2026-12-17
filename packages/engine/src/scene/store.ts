import { InstanceGpuLayout as IL, TransformLayout as TL } from '../wasm/layout.gen'

export const T = TL.size / 4
export const I = IL.size / 4
export const FLAGS = IL.offsets.flags / 4
export const MESH = IL.offsets.mesh / 4
export const MATERIAL = IL.offsets.material / 4
export const ID = IL.offsets.id / 4
/** A generational handle: 24-bit slot index, 8-bit generation. */
export type Handle = number
/** No parent, and an empty slot in the update order. */
export const NONE = 0xFFFFFFFF
/** Bit 0 of `InstanceGpu.flags` is reserved: set while the slot is live, so dead slots are skipped on the GPU too. */
export const ALIVE = 1
const MAX = 1 << 24

export const handleOf = (index: number, gen: number): number => ((gen << 24) | index) >>> 0
export const indexOf = (handle: number): number => handle & 0xFFFFFF

type Column = Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer> | Uint8Array<ArrayBuffer>
function grow<A extends Column>(a: A, length: number): A {
  return new (a.constructor as new (b: ArrayBuffer) => A)(a.buffer.transfer(length * a.BYTES_PER_ELEMENT))
}

/** SoA tables. Columns are replaced when capacity doubles: re-read them after a spawn. */
export class Store {
  capacity: number
  /** High-water mark: slots `[0, count)` have been used. */
  count = 0
  local: Float32Array<ArrayBuffer>
  localU: Uint32Array<ArrayBuffer>
  world: Float32Array<ArrayBuffer>
  worldU: Uint32Array<ArrayBuffer>
  /** Parent handle or `NONE`. */
  parent: Uint32Array<ArrayBuffer>
  gen: Uint8Array<ArrayBuffer>
  /** Local transforms changed since the last hierarchy update: none, the slots in `staleList`, or all of them. */
  pending: 'none' | 'some' | 'all' = 'none'
  stale: Uint8Array<ArrayBuffer>
  staleList: number[] = []
  /** Live children per slot. */
  children: Uint32Array<ArrayBuffer>
  /** Hierarchy pass that last rewrote the world matrix. */
  moved: Uint32Array<ArrayBuffer>
  gpuDirty: Uint8Array<ArrayBuffer>
  orderPos: Uint32Array<ArrayBuffer>
  /** Parent-before-child slot order; despawned entries become `NONE` until compaction. */
  order: Uint32Array<ArrayBuffer>
  orderLen = 0
  holes = 0
  free: number[] = []
  lo = Infinity
  hi = -1

  constructor(capacity: number) {
    this.capacity = capacity
    this.local = new Float32Array(capacity * T)
    this.localU = new Uint32Array(this.local.buffer)
    this.world = new Float32Array(capacity * I)
    this.worldU = new Uint32Array(this.world.buffer)
    this.parent = new Uint32Array(capacity)
    this.gen = new Uint8Array(capacity)
    this.stale = new Uint8Array(capacity)
    this.children = new Uint32Array(capacity)
    this.moved = new Uint32Array(capacity)
    this.gpuDirty = new Uint8Array(capacity)
    this.orderPos = new Uint32Array(capacity)
    this.order = new Uint32Array(capacity)
  }

  alive(i: number): boolean {
    return i < this.count && (this.worldU[i * I + FLAGS]! & ALIVE) !== 0
  }

  /** A free slot index, unlinked and not yet live. */
  alloc(): number {
    const i = this.free.pop()
    if (i !== undefined)
      return i
    if (this.count === this.capacity)
      this.grow()
    return this.count++
  }

  link(i: number): void {
    if (this.orderLen === this.order.length) {
      if (this.holes)
        this.compact()
      else
        this.order = grow(this.order, this.order.length * 2)
    }
    this.orderPos[i] = this.orderLen
    this.order[this.orderLen++] = i
    if (this.parent[i] !== NONE)
      this.children[indexOf(this.parent[i]!)]!++
  }

  kill(i: number): void {
    this.worldU[i * I + FLAGS] = 0
    this.gen[i]!++
    this.free.push(i)
    this.unlink(i)
    this.markGpu(i)
  }

  markStale(i?: number): void {
    if (i === undefined) {
      this.stale.fill(1, 0, this.count)
      this.pending = 'all'
    }
    else if (!this.stale[i]) {
      this.stale[i] = 1
      this.staleList.push(i)
      if (this.pending === 'none')
        this.pending = 'some'
    }
  }

  markGpu(i?: number): void {
    if (i === undefined) {
      this.gpuDirty.fill(1, 0, this.count)
      ;[this.lo, this.hi] = [0, this.count - 1]
      return
    }
    if (this.gpuDirty[i])
      return
    this.gpuDirty[i] = 1
    if (i < this.lo)
      this.lo = i
    if (i > this.hi)
      this.hi = i
  }

  /** Merged `[start, count, …]` pairs of `InstanceGpu` slots changed since the last call. */
  takeDirty(): number[] {
    const out: number[] = []
    const d = this.gpuDirty
    const end = this.hi + 1
    for (let i = this.lo; i < end;) {
      const start = d.indexOf(1, i)
      if (start < 0 || start >= end)
        break
      i = d.indexOf(0, start)
      if (i < 0 || i > end)
        i = end
      d.fill(0, start, i)
      out.push(start, i - start)
    }
    this.lo = Infinity
    this.hi = -1
    return out
  }

  snapshot(i: number): Uint32Array {
    const s = new Uint32Array(T + I + 2)
    s.set(this.localU.subarray(i * T, i * T + T))
    s.set(this.worldU.subarray(i * I, i * I + I), T)
    s[T + I] = this.parent[i]!
    s[T + I + 1] = this.gen[i]!
    return s
  }

  /** Puts a slot back to a snapshot, moving it in or out of the free list and order when liveness changes. */
  restore(i: number, s: Uint32Array): void {
    const was = this.alive(i)
    const now = (s[T + FLAGS]! & ALIVE) !== 0
    // Unlink while `parent` still names the live parent, so its child count drops.
    if (was && !now)
      this.unlink(i)
    const liveGen = this.gen[i]!
    this.localU.set(s.subarray(0, T), i * T)
    this.worldU.set(s.subarray(T, T + I), i * I)
    this.parent[i] = s[T + I]!
    this.gen[i] = s[T + I + 1]!
    if (!was && now) {
      const k = this.free.lastIndexOf(i)
      this.free.splice(k, 1)
      this.link(i)
    }
    else if (was && !now) {
      // Like `kill`: the handle that was live must go stale, even when undoing a spawn.
      this.gen[i] = liveGen + 1
      this.free.push(i)
    }
    this.markStale(i)
    this.markGpu(i)
  }

  private unlink(i: number): void {
    this.order[this.orderPos[i]!] = NONE
    this.holes++
    if (this.parent[i] !== NONE)
      this.children[indexOf(this.parent[i]!)]!--
  }

  private compact(): void {
    let n = 0
    for (let k = 0; k < this.orderLen; k++) {
      const i = this.order[k]!
      if (i === NONE)
        continue
      this.orderPos[i] = n
      this.order[n++] = i
    }
    this.orderLen = n
    this.holes = 0
  }

  private grow(): void {
    const n = this.capacity * 2
    if (n > MAX)
      throw new Error(`scene capacity over ${MAX}`)
    this.local = grow(this.local, n * T)
    this.localU = new Uint32Array(this.local.buffer)
    this.world = grow(this.world, n * I)
    this.worldU = new Uint32Array(this.world.buffer)
    this.parent = grow(this.parent, n)
    this.gen = grow(this.gen, n)
    this.stale = grow(this.stale, n)
    this.children = grow(this.children, n)
    this.moved = grow(this.moved, n)
    this.gpuDirty = grow(this.gpuDirty, n)
    this.orderPos = grow(this.orderPos, n)
    this.capacity = n
    // The GPU buffer is re-created at the new size, so every used slot uploads again.
    this.markGpu()
  }
}
