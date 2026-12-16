// pnpm caps: probes the real adapter in headless Chromium and writes bench/caps/chromium-<vendor>-<architecture>.json.
// Checks architecture §1 and §6 per device (optional features, WGSL language features, limits, timestamp resolution).
// Other browsers: run `await __heph.gpu.caps()` in the playground console and save the result under the same naming.
import { mkdirSync, writeFileSync } from 'node:fs'
import { launch } from './browser.mjs'

const b = await launch([], { unsafe: false })
const page = await b.open({ scene: 'clear' })
const { status } = await page.evaluate(() => __heph.state())
if (status !== 'running') {
  console.error(`✗ engine ${status}\n  ${(await page.evaluate(() => __heph.log())).join('\n  ')}`)
  await b.close()
  process.exit(1)
}
const caps = await page.evaluate(() => __heph.gpu.caps())
const userAgent = await page.evaluate(() => navigator.userAgent)
await b.close()

const slug = s => (s || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-')
const file = new URL(`../bench/caps/chromium-${slug(caps.adapter.vendor)}-${slug(caps.adapter.architecture)}.json`, import.meta.url)
mkdirSync(new URL('.', file), { recursive: true })
writeFileSync(file, `${JSON.stringify({
  userAgent,
  flags: [],
  date: new Date().toISOString(),
  ...caps,
}, null, 2)}\n`)
const missing = [
  'timestamp-query',
  'indirect-first-instance',
  'shader-f16',
  'float32-filterable',
  'subgroups',
  'rg11b10ufloat-renderable',
]
  .filter(f => !caps.features.includes(f))
console.log(`✓ ${file.pathname.split('/').slice(-2).join('/')}: tier ${caps.tier}, ${caps.features.length} features (missing: ${missing.join(', ') || 'none'}), timestamp step ${caps.timestampNs ?? 'n/a'} ns, multi-draw-indirect ${caps.adapter.features.includes('chromium-experimental-multi-draw-indirect')
  ? 'yes'
  : 'no'}`)
