// pnpm bench:drs [--load=N]. Real adapter, 1080p, scene graph-drs: a fullscreen load pass (N overdraws at render size) pushes the frame
// over budget, dynamic resolution must bring it under, then recover to scale 1 once the pass is toggled off. Writes bench/graph-drs.json.
import { writeFileSync } from 'node:fs'
import { launch } from './browser.mjs'

const load = process.argv.find(a => a.startsWith('--load='))?.slice(7) ?? '330'
const BUDGET = 1000 / 120
const b = await launch(['--enable-webgpu-developer-features'])
const page = await b.open({ scene: 'graph-drs', load }, { width: 1920, height: 1080 })
function sample() {
  return page.evaluate(() => ({
    scale: __heph.state().renderScale,
    ...__heph.profile(),
  }))
}

// Clock paused pins render scale 1: measure the load there first.
await page.evaluate(() => __heph.clock.pause())
await page.waitForTimeout(2000)
const full = await sample()
await page.evaluate(() => __heph.clock.resume())

const timeline = []
async function run(phase, ms) {
  for (let t = 0; t < ms; t += 250) {
    await page.waitForTimeout(250)
    const s = await sample()
    timeline.push({
      phase,
      t,
      scale: s.scale,
      loadGpuMs: s['debug.load']?.gpuMs ?? 0,
      frameMs: +(s.frame.gpuMs + s.frame.cpuMs).toFixed(3),
    })
  }
}
await run('load', 8000)
await page.evaluate(() => __heph.passes.toggle('debug.load'))
await run('recover', 10000)
const errors = b.errors
await b.close()

const loaded = timeline.filter(s => s.phase === 'load')
// Settled state: median of the last 2 s under load.
const tail = loaded.slice(-8).sort((x, y) => x.frameMs - y.frameMs)
const end = tail[tail.length >> 1]
const result = {
  load: +load,
  budgetMs: +BUDGET.toFixed(3),
  atScale1: { loadGpuMs: full['debug.load'].gpuMs, frameMs: +(full.frame.gpuMs + full.frame.cpuMs).toFixed(3) },
  minScale: Math.min(...loaded.map(s => s.scale)),
  underBudgetAt: end,
  recovered: timeline.at(-1).scale === 1,
  timeline,
  date: new Date().toISOString(),
}
writeFileSync(new URL('../bench/graph-drs.json', import.meta.url), `${JSON.stringify(result, null, 2)}\n`)
const ok = result.atScale1.frameMs > BUDGET && end.frameMs <= BUDGET && end.scale < 1 && result.recovered && !errors.length
console.log(`${ok ? '✓' : '✗'} graph-drs: at scale 1 load ${result.atScale1.loadGpuMs} ms, frame ${result.atScale1.frameMs} ms; under load scale ${end.scale}, frame ${end.frameMs} ms (≤ ${result.budgetMs}); recovered to 1: ${result.recovered}${errors.length
  ? `\n  ${errors.join('\n  ')}`
  : ''}`)
process.exit(ok ? 0 : 1)
