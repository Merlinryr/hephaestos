// pnpm test:temporal — measure display instability, without changing goldens.
import assert from 'node:assert/strict'
import { launch } from '../../tools/browser.mjs'

const b = await launch()
try {
  let mask
  for (const [gi, taa, scale] of [
    [0, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
    [1, 1, 0.75],
  ]) {
    const page = await b.open({
      scene: 'gi-cornell-cottage',
      tier: 'mid',
      gi,
      taa,
      scale,
    }, { width: 480, height: 300 })
    const data = await page.evaluate(async (mask) => {
      const h = __heph
      const caps = await h.gpu.caps()
      const ctx = new OffscreenCanvas(480, 300).getContext('2d')
      const shots = []
      h.clock.reset()
      h.clock.resume()
      h.camera.set({
        position: [-0.32, 1.45, 0.35],
        pitch: 0.06,
        yaw: -1.25,
        fovY: 0.95,
      })
      // No awaits while rendering. Keep the same jitter phase at stop and reference.
      for (let frame = 0; frame < 96; frame++) {
        if (frame < 16)
          h.camera.set({ yaw: -1.25 - (frame + 1) * 0.002 })
        const shot = h.capture()
        if ((frame >= 16 && frame < 32) || frame >= 79)
          shots.push(shot)
      }
      h.clock.pause()
      const frames = []
      for (const url of shots) {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob())
        ctx.drawImage(bitmap, 0, 0)
        bitmap.close()
        frames.push(ctx.getImageData(0, 0, 480, 300).data)
      }
      // Fixed window crop. Use the settled image to identify high-contrast boundaries.
      const last = frames.at(-1)
      const edge = mask ?? []
      if (!mask) {
        for (let y = 30; y < 255; y++) {
          for (let x = 70; x < 355; x++) {
            const i = 4 * (480 * y + x)
            if (Math.max(Math.abs(last[i + 4] - last[i - 4]), Math.abs(last[i + 1920] - last[i - 1920])) > 48)
              edge.push(i)
          }
        }
      }
      const delta = (a, b, i) => Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
      function error(a, b) {
        return edge.reduce((s, i) => s + delta(a, b, i), 0) / (3 * edge.length)
      }
      let total = 0
      let boundary = 0
      for (let f = 17; f < frames.length; f++) {
        const a = frames[f - 1]
        const b = frames[f]
        boundary += error(a, b)
        for (let i = 0; i < a.length; i += 4)
          total += delta(a, b, i)
      }
      return {
        adapter: caps.adapter.architecture,
        render: h.graph().renderSize,
        edge,
        staticRGB: total / (16 * 3 * 480 * 300),
        edgeRGB: boundary / 16,
        stop1: error(frames[0], frames[17]),
        stop8: error(frames[7], frames[24]),
      }
    }, mask)
    const { edge, ...stats } = data
    mask = edge
    console.log({
      gi,
      taa,
      scale,
      edges: edge.length,
      ...stats,
    })
    assert(edge.length > 100)
    assert(stats.staticRGB <= 1, 'static scene exceeds 1/255 mean delta')
    assert(stats.edgeRGB <= (scale === 1
      ? 3
      : 4), 'window edge shimmer')
    assert(stats.stop8 <= 2.5, 'window history did not settle after the pan')
    await page.close()
  }
  assert.deepEqual(b.errors, [])
}
finally {
  await b.close()
}
