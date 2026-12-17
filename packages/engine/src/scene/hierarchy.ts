import type { Store } from './store'
import { mulAffine, trsToAffine } from '../utils/affine'
import { TransformLayout as TL } from '../wasm/layout.gen'
import { I, NONE, T } from './store'

const POS = TL.offsets.pos / 4
const SCALE = TL.offsets.scale / 4
const ROT = TL.offsets.rot / 4

/** One pass in parent-before-child order: rewrites the world matrix of every stale slot and of every child of a rewritten one. Returns how many were rewritten. */
export function updateWorld(s: Store, pass: number): number {
  if (!s.transformsPending)
    return 0
  s.transformsPending = false
  const { order, parent, local, world, stale, moved } = s
  // Locals: module-runner import getters cost more than the loop body under Vitest.
  const [none, ts, is, trs, mul] = [NONE, T, I, trsToAffine, mulAffine]
  let n = 0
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
    stale[i] = 0
    moved[i] = pass
    s.markGpu(i)
    n++
  }
  return n
}
