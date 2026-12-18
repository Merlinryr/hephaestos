// M24 V1–V3: SSR import, denied adapter, transparency and pointer mapping, idle/hidden/offscreen submissions, mount/dispose leaks, startup marks. Host without cross-origin isolation.
/* global __web, __submits, __longtasks */
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { launch } from '../../tools/browser.mjs'
import { serve } from '../../tools/serve.mjs'

const report = {}

// V1: SSR import. Node has no window, document or navigator.gpu.
const ssr = await serve(0)
try {
  const engine = await ssr.ssrLoadModule(fileURLToPath(new URL('../../packages/engine/src/index.ts', import.meta.url)))
  assert.equal(typeof engine.createEngine, 'function')
  assert.equal(typeof globalThis.document, 'undefined')
  report.ssr = 'pass'
}
finally {
  await ssr.close()
}

// Counts queue submissions per device and long tasks from the first script on.
function INIT() {
  globalThis.__submits = new Map()
  const submit = GPUQueue.prototype.submit
  GPUQueue.prototype.submit = function (...args) {
    __submits.set(this, (__submits.get(this) ?? 0) + 1)
    return submit.apply(this, args)
  }
  globalThis.__longtasks = []
  new PerformanceObserver(l => __longtasks.push(...l.getEntries().map(e => e.duration))).observe({ type: 'longtask', buffered: true })
}

const browser = await launch(['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader'], { isolated: false })
async function open({ dpr = 1, deny = false } = {}) {
  const context = await browser.browser.newContext({
    viewport: { width: 800, height: 600 },
    deviceScaleFactor: dpr,
  })
  const page = await context.newPage()
  page.on('pageerror', e => browser.errors.push(e.message))
  await page.addInitScript(INIT)
  if (deny)
    await page.addInitScript(() => navigator.gpu.requestAdapter = async () => null)
  const requests = []
  page.on('request', r => requests.push(r.url()))
  await page.goto(`${browser.base}web.html`)
  await page.waitForFunction(() => globalThis.__web)
  return { page, context, requests }
}
const counts = page => page.evaluate(() => __web.engines.map(e => __submits.get(e.gpu?.device.queue) ?? 0))
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 100)))))

try {
  // V1: denied adapter. Content, links and posters stay usable.
  {
    const { page, context } = await open({ deny: true })
    const state = await page.evaluate(() => ({
      status: __web.engines.map(e => e.status),
      posters: [
        ...document.querySelectorAll('figure img'),
      ].map(i => getComputedStyle(i).visibility),
      link: document.querySelector('a[href]')?.getAttribute('href'),
      text: document.body.textContent.includes('Two canvases'),
    }))
    assert.deepEqual(state, {
      status: ['error', 'error'],
      posters: ['visible', 'visible'],
      link: '/',
      text: true,
    })
    await context.close()
  }

  // V1: transparent edges and pointer hits at DPR 1 and 2.
  for (const dpr of [1, 2]) {
    const { page, context } = await open({ dpr })
    assert.equal(await page.evaluate(() => crossOriginIsolated), false)
    const box = await page.locator('#orb canvas').boundingBox()
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.75)
    await settle(page)
    const hit = await page.evaluate(({ x, y }) => {
      const e = __web.engines[0]
      const r = e.canvas.getBoundingClientRect()
      const { pointer } = e.input.state
      return [pointer.x - (x - r.left) * e.canvas.width / r.width, pointer.y - (y - r.top) * e.canvas.height / r.height]
    }, { x: box.x + box.width * 0.25, y: box.y + box.height * 0.75 })
    assert.ok(hit.every(d => Math.abs(d) <= 1), `DPR ${dpr} pointer offset ${hit}`)
    // Readback in the task that renders, or the WebGPU canvas reads blank.
    const alpha = await page.evaluate(() => {
      const e = __web.engines[0]
      const { width: w, height: h } = e.canvas
      e.render()
      const ctx = new OffscreenCanvas(w, h).getContext('2d')
      ctx.drawImage(e.canvas, 0, 0)
      const row = ctx.getImageData(0, Math.round(h * 0.75), w, 1).data
      const a = Array.from({ length: w }, (_, x) => row[4 * x + 3])
      return {
        corner: ctx.getImageData(0, 0, 1, 1).data[3],
        max: Math.max(...a),
        partial: a.filter(v => v > 0 && v < 255).length,
      }
    })
    assert.equal(alpha.corner, 0, `DPR ${dpr} corner must be transparent`)
    assert.equal(alpha.max, 255, `DPR ${dpr} orb must be opaque`)
    assert.ok(alpha.partial >= 2 && alpha.partial <= 8 * dpr, `DPR ${dpr} antialiased edge: ${alpha.partial} partial pixels`)
    report[`dpr${dpr}`] = { pointer: hit, alpha }
    await context.close()
  }

  // V2: idle (on-demand) and offscreen (continuous, scrolled away) for 5 s, then a hidden tab for 5 s.
  const { page, context, requests } = await open()
  const marks = await page.evaluate(() => Object.fromEntries(['heph:input', 'heph:first-frame'].map(n => [
    n,
    performance.getEntriesByName(n).map(m => Math.round(m.startTime)),
  ])))
  report.startup = {
    marks,
    wasm: requests.some(u => u.includes('.wasm')),
    scripts: requests.filter(u => /\.(?:ts|js)(?:\?|$)/.test(u)).length,
  }
  assert.equal(report.startup.wasm, false, 'the web host must not load WASM')
  await page.locator('#click').scrollIntoViewIfNeeded()
  await settle(page)
  assert.deepEqual(await page.evaluate(() => __web.engines.map(e => [e.status, e.schedule])), [
    ['hidden', 'continuous'],
    ['running', 'on-demand'],
  ])
  let before = await counts(page)
  await page.waitForTimeout(5000)
  assert.deepEqual(await counts(page), before, 'offscreen and idle canvases must not submit')

  // Resume on input; one invalidation redraws a static scene exactly once.
  await page.mouse.move(400, 300)
  await settle(page)
  const afterInput = await counts(page)
  assert.ok(afterInput[1] > before[1], 'input must wake an on-demand canvas')
  await page.evaluate(() => __web.engines[1].invalidate())
  await settle(page)
  assert.equal((await counts(page))[1] - afterInput[1], 1, 'one invalidation, one frame')

  await page.evaluate(() => scrollTo(0, 0))
  await settle(page)
  assert.equal(await page.evaluate(() => __web.engines[0].status), 'running')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await settle(page)
  before = await counts(page)
  await page.waitForTimeout(5000)
  assert.deepEqual(await counts(page), before, 'a hidden tab must not submit')
  await page.evaluate(() => {
    delete document.visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await settle(page)
  assert.ok((await counts(page))[0] > before[0], 'a visible tab resumes')

  // V3: mount and dispose 20 times; listeners return to baseline and every device is destroyed.
  const cdp = await context.newCDPSession(page)
  const listeners = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    const { metrics } = await cdp.send('Performance.getMetrics')
    return metrics.find(m => m.name === 'JSEventListeners').value
  }
  await cdp.send('Performance.enable')
  const baseline = await listeners()
  const lost = await page.evaluate(async () => {
    const reasons = []
    for (let i = 0; i < 20; i++) {
      const figure = document.createElement('figure')
      figure.append(document.createElement('canvas'))
      document.body.prepend(figure)
      const e = await __web.mount(figure)
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      const device = e.gpu.device
      e.dispose()
      figure.remove()
      reasons.push((await device.lost).reason)
    }
    return reasons
  })
  assert.ok(lost.every(r => r === 'destroyed'), `devices: ${lost}`)
  const after = await listeners()
  assert.equal(after, baseline, `listeners ${baseline} → ${after}`)
  report.dispose = {
    mounts: 20,
    listeners: [baseline, after],
  }
  report.longtasks = await page.evaluate(() => __longtasks.map(Math.round))
  await context.close()
  assert.deepEqual(browser.errors, [])
  console.log(JSON.stringify(report, null, 1))
  console.log('M24 web: pass')
}
finally {
  await browser.close()
}
