import { expect, it } from 'vitest'
import profiles from '../../../../bench/profiles.json'
import { Scene } from './scene'

// V5 budgets on desktop-mid, scaled by the dev factor; ungated until the owner sets it (ROADMAP rule 11).
const factor: number | null = profiles.dev.factor

it('hierarchy update: 100k with 1k dirty ≤ 0.5 ms, 1M flat full ≤ 6 ms', async ({ bench }) => {
  const tree = new Scene({ capacity: 1 << 17 })
  const nodes: number[] = []
  for (let i = 0; i < 100_000; i++) {
    nodes.push(tree.spawn(i % 8
      ? { parent: nodes[i >> 3]! }
      : {}))
  }
  tree.update()
  const flat = new Scene({ capacity: 1 << 20 })
  for (let i = 0; i < 1_000_000; i++)
    flat.spawn()

  // Slots ≥ 12,500 have no children, so 1k stale leaves rewrite exactly 1k matrices.
  let rewritten = 0
  const dirty = await bench('100k, 1k dirty', () => {
    for (let i = 0; i < 1000; i++)
      tree.store.stale[12_500 + i * 87] = 1
    rewritten = tree.update()
    tree.store.takeDirty()
  }).run()
  const full = await bench('1M flat, full', () => {
    flat.store.stale.fill(1)
    flat.update()
    flat.store.takeDirty()
  }).run()
  expect(rewritten).toBe(1000)
  process.stderr.write(`V5 p50: 100k/1k dirty ${dirty.latency.p50!.toFixed(3)} ms, 1M flat ${full.latency.p50!.toFixed(3)} ms, dev factor ${factor}\n`)
  if (factor !== null) {
    expect(dirty.latency.p50).toBeLessThanOrEqual(0.5 * factor)
    expect(full.latency.p50).toBeLessThanOrEqual(6 * factor)
  }
}, 120_000)
