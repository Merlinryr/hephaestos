import type { Transform } from '../wasm/layout.gen'
import { describe, expect, it } from 'vitest'
import { Scene } from './scene'
import { I, NONE } from './store'

function rng(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

function randomTransform(r: () => number): Transform {
  const q = [
    r() - 0.5,
    r() - 0.5,
    r() - 0.5,
    r() - 0.5,
  ]
  const l = Math.hypot(...q)
  return {
    pos: [r() * 10 - 5, r() * 10 - 5, r() * 10 - 5],
    scale: 0.5 + r(),
    rot: q.map(v => v / l) as Transform['rot'],
  }
}

// Independent reference: rotate the basis with v' = v + 2w(q×v) + 2q×(q×v), in f64 4×4.
type M4 = number[]
function rotate([x, y, z, w]: Transform['rot'], v: number[]): number[] {
  const c1 = [y * v[2]! - z * v[1]!, z * v[0]! - x * v[2]!, x * v[1]! - y * v[0]!]
  const c2 = [y * c1[2]! - z * c1[1]!, z * c1[0]! - x * c1[2]!, x * c1[1]! - y * c1[0]!]
  return v.map((vi, k) => vi + 2 * w * c1[k]! + 2 * c2[k]!)
}
function trs(t: Transform): M4 {
  const cols = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].map(e => rotate(t.rot, e).map(c => c * t.scale))
  return [0, 1, 2, 3].flatMap(r => r < 3
    ? [
        cols[0]![r]!,
        cols[1]![r]!,
        cols[2]![r]!,
        t.pos[r]!,
      ]
    : [0, 0, 0, 1])
}
function mul(a: M4, b: M4): M4 {
  return Array.from({ length: 16 }, (_, k) => [0, 1, 2, 3].reduce((s, j) => s + a[(k >> 2) * 4 + j]! * b[j * 4 + (k & 3)]!, 0))
}
function reference(scene: Scene, h: number): M4 {
  const inst = scene.get(h)!
  const m = trs(inst.transform)
  return inst.parent === undefined
    ? m
    : mul(reference(scene, inst.parent), m)
}

function tables(s: Scene): number[][] {
  const { store } = s
  return [
    store.localU,
    store.worldU,
    store.parent,
    store.gen,
  ].map(a => [
    ...a.subarray(0, store.count * (a.length / store.capacity)),
  ])
}

describe('handles', () => {
  it('reuse bumps the generation and rejects the stale handle', () => {
    const s = new Scene({ capacity: 2 })
    const a = s.spawn()
    s.despawn(a)
    const b = s.spawn()
    expect(b & 0xFFFFFF).toBe(a & 0xFFFFFF)
    expect(b >>> 24).toBe((a >>> 24) + 1)
    expect(() => s.get(a)).toThrow(/stale/)
    expect(s.get(b)).toBeDefined()
  })

  it('undo of a spawn stales its handle, redo brings the same handle back', () => {
    const s = new Scene()
    const a = s.spawn()
    s.undo()
    expect(() => s.get(a)).toThrow(/stale/)
    s.redo()
    expect(s.get(a)).toBeDefined()
    s.undo()
    const b = s.spawn()
    expect(b).not.toBe(a)
    expect(() => s.get(a)).toThrow(/stale/)
  })

  it('sets a material as one undo step', () => {
    const scene = new Scene()
    const h = scene.spawn({ material: 7 })
    scene.setMaterial(h, 0x0F_11_22_33)
    expect(scene.get(h)!.material).toBe(0x0F_11_22_33)
    scene.undo()
    expect(scene.get(h)!.material).toBe(7)
    scene.redo()
    expect(scene.get(h)!.material).toBe(0x0F_11_22_33)
  })
  it('despawns children with their parent and grows past capacity', () => {
    const s = new Scene({ capacity: 2 })
    const root = s.spawn({ flags: 2 })
    const kid = s.spawn({ parent: root })
    const grandkid = s.spawn({ parent: kid, flags: 2 })
    expect(s.query(2)).toEqual([root, grandkid])
    s.despawn(kid)
    expect(s.query()).toEqual([root])
    expect(() => s.get(grandkid)).toThrow(/stale/)
    expect(s.store.takeDirty()).toEqual([0, 3])
  })
})

describe('hierarchy', () => {
  it('matches the reference on 10k random nodes with despawn and respawn', () => {
    const r = rng(1)
    const s = new Scene()
    const live: number[] = []
    for (let n = 0; n < 14_000; n++) {
      const op = r()
      if (op < 0.03 && live.length) {
        s.despawn(live[Math.floor(r() * live.length)]!)
        live.splice(0, live.length, ...s.query())
      }
      else if (op < 0.13 && live.length) {
        s.setTransform(live[Math.floor(r() * live.length)]!, randomTransform(r))
      }
      else {
        const parent = live.length && r() < 0.8
          ? live[Math.floor(r() * live.length)]
          : undefined
        live.push(s.spawn({
          transform: randomTransform(r),
          ...(parent === undefined
            ? {}
            : { parent }),
        }))
      }
      if (n % 1000 === 0)
        s.update()
    }
    s.update()
    expect(live.length).toBeGreaterThanOrEqual(10_000)
    for (const h of live) {
      const ref = reference(s, h)
      const w = s.store.world.subarray((h & 0xFFFFFF) * I, (h & 0xFFFFFF) * I + 12)
      for (let k = 0; k < 12; k++)
        expect(w[k]).toBeCloseTo(ref[k]!, 2)
    }
  })
})

describe('dirty ranges', () => {
  it('cover exactly the 1k updated instances out of 100k', () => {
    const r = rng(2)
    const s = new Scene()
    const hs = Array.from({ length: 100_000 }, () => s.spawn())
    s.update()
    expect(s.store.takeDirty()).toEqual([0, 100_000])
    const picked = new Set<number>()
    while (picked.size < 1000)
      picked.add(Math.floor(r() * hs.length))
    for (const i of picked)
      s.setTransform(hs[i]!, randomTransform(r))
    expect(s.update()).toBe(1000)
    const covered: number[] = []
    const ranges = s.store.takeDirty()
    for (let k = 0; k < ranges.length; k += 2) {
      for (let i = ranges[k]!; i < ranges[k]! + ranges[k + 1]!; i++)
        covered.push(i)
    }
    expect(covered).toEqual([...picked].sort((a, b) => a - b))
  })

  it('uploads each range straight from the table', () => {
    const s = new Scene()
    const hs = Array.from({ length: 10 }, () => s.spawn())
    s.update()
    s.store.takeDirty()
    s.setTransform(hs[2]!, randomTransform(rng(3)))
    s.setTransform(hs[3]!, randomTransform(rng(4)))
    s.update()
    const calls: unknown[][] = []
    s.upload({
      writeBuffer: (...a: unknown[]) => calls.push(a),
    } as unknown as GPUQueue, {} as GPUBuffer)
    expect(calls).toEqual([
      [
        {},
        128,
        s.store.world.buffer,
        128,
        128,
      ],
    ])
  })
})

describe('undo', () => {
  it('undoes 1,000 random edits and redoes them to the same tables', () => {
    const r = rng(5)
    const s = new Scene({ capacity: 64 })
    for (let n = 0; n < 200; n++) {
      s.spawn({
        transform: randomTransform(r),
      })
    }
    s.update()
    const initial = s.query()
    for (let n = 0; n < 1000; n++) {
      const live = s.query()
      const h = live[Math.floor(r() * live.length)]!
      const op = r()
      if (op < 0.15) {
        s.despawn(h)
      }
      else if (op < 0.45) {
        s.spawn({
          transform: randomTransform(r),
          ...(r() < 0.5
            ? { parent: h }
            : {}),
        })
      }
      else {
        s.setTransform(h, randomTransform(r))
      }
    }
    s.update()
    const after = tables(s)
    for (let n = 0; n < 1000; n++)
      expect(s.undo()).toBe(true)
    s.update()
    expect(s.query()).toEqual(initial)
    while (s.redo());
    s.update()
    expect(tables(s)).toEqual(after)
    const kids = new Uint32Array(s.store.count)
    for (const h of s.query()) {
      const p = s.store.parent[h & 0xFFFFFF]!
      if (p !== NONE)
        kids[p & 0xFFFFFF]!++
    }
    expect(s.store.children.subarray(0, s.store.count)).toEqual(kids)
  })
})

it('skips clean frames and propagates parent edits, undo and redo after an idle frame', () => {
  const s = new Scene()
  const parent = s.spawn()
  const child = s.spawn({ parent })
  expect(s.update()).toBe(2)
  const before = s.get(child)!.world
  expect(s.update()).toBe(0)
  s.setTransform(parent, randomTransform(rng(12)))
  expect(s.update()).toBe(2)
  const after = s.get(child)!.world
  expect(after).not.toEqual(before)
  expect(s.update()).toBe(0)
  s.undo()
  expect(s.update()).toBe(2)
  expect(s.get(child)!.world).toEqual(before)
  expect(s.update()).toBe(0)
  s.redo()
  expect(s.update()).toBe(2)
  expect(s.get(child)!.world).toEqual(after)
})
