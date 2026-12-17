// pnpm bench [scene] [--profile=dev] [--frames=300] [--geometry]. Real adapter, 1080p, writes bench/<scene>.json.
import { readFileSync, writeFileSync } from 'node:fs'
import { launch } from './browser.mjs'
import { geometryTiming } from './geometry-timing.mjs'

const args = process.argv.slice(2)
const opt = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const scene = args.find(a => !a.startsWith('--')) ?? 'clear'
const frames = +opt('frames', 300)
const profiles = JSON.parse(readFileSync(new URL('../bench/profiles.json', import.meta.url), 'utf8'))
const name = opt('profile', 'dev')
const profile = profiles[name]
if (!profile)
  throw new Error(`unknown profile ${name}`)
const base = profile.base ? profiles[profile.base] : profile
const factor = profile.base ? profile.factor : 1

// Developer features stop timestamp queries being quantized to 100 µs.
const b = await launch(['--enable-webgpu-developer-features'])
const page = await b.open({ scene }, { width: 1920, height: 1080 })
let result
let geometry
try {
  result = await page.evaluate(n => __heph.frames(n), frames)
  if (args.includes('--geometry')) {
    geometry = await page.evaluate(geometryTiming)
    console.log('Geometry GPU medians (separate run)', geometry)
  }
}
finally {
  await b.close()
}
const { cpuMs, profile: timings } = result

const v = cpuMs.sort((x, y) => x - y)
// frame: main-thread ms over all frames (median, p95) and GPU median (timestamps, else submit → done). Passes: medians of the last 64 frames.
const passes = {
  ...timings,
  frame: {
    cpuMs: { median: +v[Math.floor(v.length / 2)].toFixed(3), p95: +v[Math.floor(v.length * 0.95)].toFixed(3) },
    gpuMs: timings.frame.gpuMs,
  },
}
const budget = factor == null
  ? null
  : { cpuMs: base.cpuMs * factor, gpuMs: base.gpuMs * factor }
writeFileSync(new URL(`../bench/${scene}.json`, import.meta.url), `${JSON.stringify({
  scene,
  profile: name,
  frames,
  budget,
  passes,
  geometry,
  date: new Date().toISOString(),
}, null, 2)}\n`)

const f = passes.frame
console.log(`${scene} (${frames} frames, profile ${name}): cpu median ${f.cpuMs.median.toFixed(3)} ms p95 ${f.cpuMs.p95.toFixed(3)} ms, gpu median ${f.gpuMs.toFixed(3)} ms`)
if (!budget) {
  console.warn(`profile ${name} has no factor yet: not gated`)
}
else if (f.cpuMs.median > budget.cpuMs || f.gpuMs > budget.gpuMs) {
  console.error(`✗ over budget (cpu ${budget.cpuMs} ms, gpu ${budget.gpuMs} ms)`)
  process.exit(1)
}
