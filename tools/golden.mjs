// pnpm test:gpu [scene…] [--caps=min] [--lose] [--update]. --lose destroys the device first and expects recovery within 2 s. Renders every scene with a `golden` field on SwiftShader and diffs it.
// Captures are taken at clock step 10 from a reset clock, twice: both must be pixel-identical. A scene's `order` must match __heph.graph().
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { launch } from './browser.mjs'

const args = process.argv.slice(2)
const update = args.includes('--update')
const lose = args.includes('--lose')
const caps = args.find(a => a.startsWith('--caps='))?.slice(7) ?? 'full'
const only = args.filter(a => !a.startsWith('--'))
const scenesDir = new URL('../apps/playground/scenes/', import.meta.url)
const goldenDir = new URL('../tests/golden/', import.meta.url)
const outDir = new URL('out/', goldenDir)
const defaults = { mad: 0.005, off: 0.001 } // ROADMAP default thresholds

const scenes = readdirSync(scenesDir)
  .filter(f => f.endsWith('.json'))
  .map(f => ({
    name: f.slice(0, -5),
    ...JSON.parse(readFileSync(new URL(f, scenesDir), 'utf8')),
  }))
  .flatMap(s => s.golden?.daylight
    ? [
        s,
        {
          name: `${s.name}-lit`,
          source: s.name,
          golden: {
            cases: {
              morning: { hour: 8 },
              noon: { hour: 12 },
            },
          },
        },
      ]
    : [s])
  .filter(s => s.golden && (!only.length || only.includes(s.name)))
  .flatMap(s => s.golden.compareBrickLods
    ? [
        { ...s, brickLod: 0 },
        { ...s, brickLod: 1 },
      ]
    : [s])

const png = url => Buffer.from(url.split(',')[1], 'base64')

// In-page diff: mean absolute difference and share of pixels off by more than 8/255, plus an amplified diff image.
async function diff([a, b]) {
  const pixels = async (url) => {
    const img = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d')
    g.drawImage(img, 0, 0)
    return g.getImageData(0, 0, img.width, img.height)
  }
  const [x, y] = await Promise.all([
    pixels(a),
    pixels(b),
  ])
  if (x.width !== y.width || x.height !== y.height)
    return { mad: 1, off: 1, diff: null }
  const out = new ImageData(x.width, x.height)
  let sum = 0
  let off = 0
  for (let i = 0; i < x.data.length; i += 4) {
    let max = 0
    for (let c = 0; c < 3; c++) {
      const e = Math.abs(x.data[i + c] - y.data[i + c])
      sum += e
      max = Math.max(max, e)
    }
    off += max > 8
      ? 1
      : 0
    out.data[i] = Math.min(255, max * 8)
    out.data[i + 3] = 255
  }
  const canvas = new OffscreenCanvas(x.width, x.height)
  canvas.getContext('2d').putImageData(out, 0, 0)
  const blob = await canvas.convertToBlob()
  const diff = await new Promise(r => Object.assign(new FileReader(), {
    onload: e => r(e.target.result),
  }).readAsDataURL(blob))
  const n = x.width * x.height
  return { mad: sum / (n * 3 * 255), off: off / n, diff }
}

const b = await launch(['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader'])
mkdirSync(outDir, { recursive: true })
let failed = scenes.length === 0
let page
for (const s of scenes) {
  // One live page at a time: earlier pages would keep rendering on SwiftShader's CPU and starve this one.
  await page?.close()
  page = await b.open({
    scene: s.source ?? s.name,
    ...(s.source
      ? { passes: 'geometry.cull,deferred', hour: 17 }
      : {}),
    caps,
    brickLod: s.brickLod ?? '',
  })
  const { status } = await page.evaluate(() => __heph.state())
  if (status !== 'running') {
    console.error(`✗ ${s.name}: engine ${status}\n  ${(await page.evaluate(() => __heph.log())).join('\n  ')}`)
    failed = true
    continue
  }
  if (lose) {
    await page.evaluate(() => __heph.gpu.loseDevice())
    await page.waitForFunction(() => __heph.state().status === 'running', null, { timeout: 2000 })
  }
  if (s.order) {
    const order = (await page.evaluate(() => __heph.graph())).passes.map(p => p.name)
    if (order.join() !== s.order.join()) {
      console.error(`✗ ${s.name}: pass order ${order.join(' → ')}, expected ${s.order.join(' → ')}`)
      failed = true
    }
  }
  // A scene's `golden.cases` add captures of the same page with another view mode, camera and/or selection (debug toolkit scenes).
  const cases = [
    [s.name, {}],
    ...Object.entries(s.golden.cases ?? {}).map(([k, c]) => [`${s.name}.${k}`, c]),
  ]
  const camera = s.golden.cases && await page.evaluate(() => __heph.camera.get())
  for (const [id, c] of cases) {
    if (s.golden.cases) {
      // select: an entity index; its gizmo shows (translate, world).
      await page.evaluate(async ({ view, cam, select, hour, tier }) => {
        if (tier)
          await __heph.gpu.tier(tier)
        if (hour !== undefined)
          __heph.hour(hour)
        await __heph.view(view)
        __heph.camera.set(cam)
        __heph.select(select === undefined
          ? undefined
          : __heph.scene.query()[select])
      }, {
        hour: c.hour,
        tier: c.tier,
        view: c.view ?? 'lit',
        cam: {
          ...camera,
          ...c.camera,
        },
        select: c.select,
      })
    }
    const replay = () => page.evaluate((frames) => {
      __heph.clock.reset()
      if (frames) {
        for (let i = 0; i < frames; i++) __heph.step()
      }
      else {
        __heph.step(10)
      }
      return __heph.capture()
    }, c.frames)
    const shot = await replay()
    if (s.brickLod !== undefined) {
      const flags = await page.evaluate(() => __heph.culling())
      if (!flags.includes(s.brickLod + 1))
        throw new Error(`${id}: missing LOD ${s.brickLod}`)
    }
    if (shot !== await replay()) {
      console.error(`✗ ${id}: two replays differ`)
      failed = true
    }
    const ref = new URL(`${id}.png`, goldenDir)
    const output = s.brickLod === 1
      ? `${id}.far`
      : id
    writeFileSync(new URL(`${output}.png`, outDir), png(shot))
    if (update && s.brickLod !== 1) {
      writeFileSync(ref, png(shot))
      console.log(`↻ ${id}: reference updated`)
      continue
    }
    if (!existsSync(ref)) {
      console.error(`✗ ${id}: no reference, the lead runs --update`)
      failed = true
      continue
    }
    const tol = {
      ...defaults,
      ...s.golden,
    }
    const r = await page.evaluate(diff, [shot, `data:image/png;base64,${readFileSync(ref).toString('base64')}`])
    if (r.diff)
      writeFileSync(new URL(`${output}.diff.png`, outDir), png(r.diff))
    const ok = r.mad <= tol.mad && r.off <= tol.off
    failed ||= !ok
    console.log(`${ok ? '✓' : '✗'} ${id} [caps=${caps}${lose ? ', lost' : ''}]: mad ${(r.mad * 100).toFixed(3)}% (≤ ${tol.mad * 100}%), off ${(r.off * 100).toFixed(3)}% (≤ ${tol.off * 100}%)`)
  }
}
if (b.errors.length) {
  console.error(`✗ console errors:\n  ${b.errors.join('\n  ')}`)
  failed = true
}
await b.close()
process.exit(failed ? 1 : 0)
