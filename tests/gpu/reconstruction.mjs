import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { launch } from '../../tools/browser.mjs'

const b = await launch(['--enable-webgpu-developer-features'])
const scene = 'gi-cornell-cottage'
const width = 400
const height = 250

async function pan(tier, scale, factor = 1) {
  const page = await b.open({
    scene,
    tier,
    scale,
    gi: 0,
    shadow: 0,
    taa: Number(factor === 1),
  }, { width: width * factor, height: height * factor })
  const frames = await page.evaluate(({ width, height }) => {
    const h = __heph
    h.clock.reset()
    h.clock.resume()
    h.camera.set({
      position: [-0.32, 1.45, 0.35],
      pitch: 0.06,
      yaw: -1.25,
      fovY: 0.95,
    })
    const ctx = new OffscreenCanvas(width, height).getContext('2d')
    const shots = []
    for (let i = 0; i < 32; i++) {
      if (i >= 16)
        h.camera.set({ yaw: -1.25 - (i - 15) * 0.003 })
      const shot = h.capture()
      if (i >= 16 && i % 2)
        shots.push(shot)
    }
    return Promise.all(shots.map(async (url) => {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob())
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, width, height)
      bitmap.close()
      const pixels = ctx.getImageData(0, 0, width, height).data
      return Array.from({ length: width * height }, (_, i) => pixels[4 * i + 1])
    }))
  }, { width, height })
  await page.close()
  return frames
}

function compare(ref, frames) {
  let total = 0
  let edges = 0
  let gradient = 0
  let expected = 0
  for (const [k, image] of ref.entries()) {
    const actual = frames[k]
    for (let i = width; i < image.length - width; i++) {
      if (i % width < 2 || i % width >= width - 2)
        continue
      const contrast = a => Math.hypot(a[i - 1] - a[i + 1], a[i - width] - a[i + width])
      const g = contrast(image)
      if (g < 60)
        continue
      total += Math.abs(image[i] - actual[i])
      expected += g
      gradient += contrast(actual)
      edges++
    }
  }
  assert(edges > 1000)
  return { error: total / edges, contrast: gradient / expected }
}

async function wall(tier) {
  const page = await b.open({ scene, tier, scale: 1 }, { width: 960, height: 800 })
  const result = await page.evaluate(async () => {
    const h = __heph
    h.camera.set({
      position: [-0.32, 1.45, 1.81],
      pitch: -0.08,
      yaw: -0.34,
      fovY: 1.1,
    })
    h.clock.reset()
    h.clock.resume()
    const shots = []
    for (let i = 0; i < 96; i++) {
      const url = h.capture()
      if (i === 79 || i === 95)
        shots.push(url)
    }
    h.clock.pause()
    const ctx = new OffscreenCanvas(960, 800).getContext('2d')
    const patches = []
    for (const url of shots) {
      const bmp = await createImageBitmap(await (await fetch(url)).blob())
      ctx.drawImage(bmp, 0, 0)
      bmp.close()
      patches.push(ctx.getImageData(320, 212, 255, 88).data)
    }
    const [a, b] = patches
    let noise = 0
    let drift = 0
    let count = 0
    for (let y = 8; y < 80; y++) {
      for (let x = 8; x < 247; x++) {
        const i = 4 * (255 * y + x) + 1
        const local = (b[i - 32] + b[i + 32] + b[i - 8160] + b[i + 8160]) / 4
        noise += (local - b[i]) ** 2
        drift += (a[i] - b[i]) ** 2
        count++
      }
    }
    // Let the display loop run normally with jitter and motion. No readback here.
    h.clock.resume()
    const times = []
    await new Promise((resolve) => {
      let frame = 0
      function move(t) {
        h.camera.set({ yaw: -0.34 + 0.18 * Math.sin(frame * 0.025) })
        if (frame >= 32)
          times.push(t)
        if (++frame < 129)
          requestAnimationFrame(move)
        else
          resolve()
      }
      requestAnimationFrame(move)
    })
    const profile = h.profile()
    const caps = await h.gpu.caps()
    return {
      noise: Math.sqrt(noise / count),
      drift: Math.sqrt(drift / count),
      memory: h.graph().memoryBytes,
      adapter: caps.adapter.architecture,
      size: h.graph().renderSize,
      rafHz: 96000 / (times.at(-1) - times[0]),
      frame: profile.frame.gpuMs,
      taa: profile['post.taa'].gpuMs,
      image: shots[1],
    }
  })
  await page.close()
  const { image, ...stats } = result
  if (process.argv.includes('--save'))
    writeFileSync(new URL(`../../target/reconstruction-${tier}.png`, import.meta.url), Buffer.from(image.split(',')[1], 'base64'))
  return stats
}

try {
  const ref = await pan('mid', 1, 3)
  for (const tier of ['low', 'mid']) {
    for (const scale of [1, 0.75]) {
      const { error, contrast } = compare(ref, await pan(tier, scale))
      console.log(tier, scale, { error, contrast })
      assert(error < (scale === 1
        ? 23
        : 28), 'moving window differs from supersampled edges')
      assert(contrast > (scale === 1
        ? 0.87
        : 0.8), 'moving detail blurred')
    }
    const stats = await wall(tier)
    console.log(tier, stats)
    assert(stats.noise < 0.5 && stats.drift < 0.8, 'unstable or mottled plaster')
  }
  assert.deepEqual(b.errors, [])
}
finally {
  await b.close()
}
