import type { Store } from './store'
import { mulAffine, trsToAffine } from '../utils/affine'
import { TransformLayout as TL } from '../wasm/layout.gen'
import { I, NONE, T } from './store'

const POS = TL.offsets.pos / 4
const SCALE = TL.offsets.scale / 4
const ROT = TL.offsets.rot / 4

/** One pass in parent-before-child order: rewrites the world matrix of every stale slot and of every child of a rewritten one. Returns how many were rewritten. */
export function updateWorld(s: Store, pass: number): number {
  const { pending, staleList: list, order, parent, local, world, stale, moved, children } = s
  if (pending === 'none')
    return 0
  s.pending = 'none'
  // Locals: module-runner import getters cost more than the loop body under Vitest.
  const [none, ts, is, trs, mul] = [NONE, T, I, trsToAffine, mulAffine]
  let leaves = pending === 'some'
  for (let k = 0; leaves && k < list.length; k++)
    leaves = !children[list[k]!]
  let n = 0
  // Stale leaves only: their parents are not stale, so each one composes on its own, in any order.
  if (leaves) {
    for (let k = 0; k < list.length; k++) {
      const i = list[k]!
      stale[i] = 0
      if (!s.alive(i))
        continue
      const p = parent[i]!
      const t = i * ts
      trs(world, i * is, local[t + POS]!, local[t + POS + 1]!, local[t + POS + 2]!, local[t + SCALE]!, local[t + ROT]!, local[t + ROT + 1]!, local[t + ROT + 2]!, local[t + ROT + 3]!)
      if (p !== none)
        mul(world, i * is, world, (p & 0xFFFFFF) * is, world, i * is)
      s.markGpu(i)
      n++
    }
    list.length = 0
    return n
  }
  list.length = 0
  for (let k = 0, len = s.orderLen; k < len; k++) {
    const i = order[k]!
    if (i === none)
      continue
    const p = parent[i]!
    const pi = p === none
      ? -1
      : p & 0xFFFFFF
    if (!stale[i] && (pi < 0 || moved[pi] !== pass))
      continue
    const t = i * ts
    const w = i * is
    trs(world, w, local[t + POS]!, local[t + POS + 1]!, local[t + POS + 2]!, local[t + SCALE]!, local[t + ROT]!, local[t + ROT + 1]!, local[t + ROT + 2]!, local[t + ROT + 3]!)
    if (pi >= 0)
      mul(world, w, world, pi * is, world, w)
    moved[i] = pass
    if (pending === 'some')
      s.markGpu(i)
    n++
  }
  if (pending === 'all')
    s.markGpu()
  // Also clears dead slots, so `markStale` lists a reused slot again.
  stale.fill(0, 0, s.count)
  return n
}
