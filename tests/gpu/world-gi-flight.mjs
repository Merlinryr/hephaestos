import assert from 'node:assert/strict'
import { launch } from '../../tools/browser.mjs'

// Real-time stress replay. Keep the CPU, presentation and GPU clocks coupled.
const browser = await launch()
try {
  const low = process.argv.includes('--low')
  const page = await browser.open({
    scene: 'gi-cornell-cottage',
    tier: low ? 'low' : 'mid',
    gi: process.argv.includes('--sky')
      ? '0'
      : 'rc',
  }, low
    ? { width: 1280, height: 720 }
    : { width: 1920, height: 1080 })
  const stats = await page.evaluate(async () => {
    const h = __heph
    const scene = h.scene.save()
    const open = {
      ...scene,
      entities: scene.entities.filter(e => e.transform.pos[0] !== -2.125),
    }
    const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
    for (let i = 0; i < 120; i++) await tick()
    const start = await tick()
    let last = start
    const intervals = []
    const edits = []
    let edit = 0
    let minScale = 1
    while (last - start < 60000) {
      const t = (last - start) / 1000
      const a = t * Math.PI / 5
      h.camera.set({
        position: [0.8 * Math.sin(a), 1.4 + 0.3 * Math.cos(a), 1.2 + 0.45 * Math.sin(2 * a)],
        yaw: -0.5 + 1.15 * Math.cos(a),
        pitch: -0.13 + 0.25 * Math.sin(a),
      })
      h.hour(12 - 4 * Math.cos(a / 3))
      const changed = t >= 2.5 + edit * 5
      if (changed) {
        h.scene.load({
          entities: edit % 2
            ? scene.entities
            : open.entities,
        })
        edit++
      }
      const now = await tick()
      intervals.push(now - last)
      if (changed)
        edits.push(now - last)
      last = now
      minScale = Math.min(minScale, h.state().renderScale)
    }
    intervals.sort((a, b) => a - b)
    return {
      fps: intervals.length * 1000 / (last - start),
      minScale,
      p95: intervals[Math.floor(intervals.length * 0.95)],
      p99: intervals[Math.floor(intervals.length * 0.99)],
      worst: intervals.at(-1),
      over17: intervals.filter(v => v > 17).length,
      edits,
      status: h.state().status,
    }
  })
  console.log(stats)
  assert.equal(stats.status, 'running')
  assert.equal(stats.edits.length, 12)
  assert.deepEqual(browser.errors, [])
}
finally {
  await browser.close()
}
