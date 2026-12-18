import assert from 'node:assert/strict'
import { launch } from '../../tools/browser.mjs'

const browser = await launch(['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader'])
try {
  const page = await browser.open({
    scene: 'gi-cornell-cottage',
    tier: 'mid',
    caps: process.argv.includes('--caps=min')
      ? 'min'
      : 'full',
    scale: 1,
    taa: 0,
  }, { width: 301, height: 173 })
  const results = await page.evaluate(async () => {
    const h = __heph
    h.clock.pause()
    const size = h.graph().resources['gi.red'].size
    const canvas = new OffscreenCanvas(301, 173).getContext('2d')
    const capture = async (frames) => {
      for (let i = 1; i < frames; i++) h.step()
      const image = await createImageBitmap(await (await fetch(h.capture())).blob())
      canvas.drawImage(image, 0, 0)
      image.close()
      return canvas.getImageData(0, 0, 301, 173).data
    }
    const mean = (a, channel) => {
      // Fixed patch of neutral plaster on the back wall. The edited wall is outside it.
      let sum = 0
      for (let y = 49; y < 71; y++) {
        for (let x = 89; x < 128; x++)
          sum += a[4 * (y * 301 + x) + channel]
      }
      return sum / (39 * 22)
    }
    await h.view('gi')
    const scene = h.scene.save()
    const wall = scene.entities.find(e => e.transform.pos[0] === -2.125)
    const recolor = async (color) => {
      wall.material = color
      h.scene.load(scene)
      h.clock.reset()
      return capture(48)
    }
    const removeWall = async () => {
      h.scene.load({
        ...scene,
        entities: scene.entities.filter(e => e !== wall),
      })
      return capture(30)
    }
    // Queue identical frame sequences before yielding to the browser's animation loop.
    const redShot = recolor('#ed2714')
    const removedRedShot = removeWall()
    const greenShot = recolor('#14ed27')
    const removedGreenShot = removeWall()
    const [red, afterRed, green, afterGreen] = await Promise.all([
      redShot,
      removedRedShot,
      greenShot,
      removedGreenShot,
    ])
    const residual = afterRed.reduce((sum, v, i) => sum + Math.abs(v - afterGreen[i]), 0) / afterRed.length
    await recolor('#14ed27')
    const settled = await capture(8)
    const drift = Math.abs(mean(green, 1) - mean(settled, 1))
    await h.view('gi-samples')
    h.clock.reset()
    const accumulated = mean(await capture(32), 0)
    h.camera.set({ yaw: scene.camera.yaw + Math.PI })
    const cut = mean(await capture(1), 0)
    h.camera.set(scene.camera)
    await capture(16)
    h.scene.load(scene)
    const edited = mean(await capture(1), 0)
    await h.view('lit')
    await h.gpu.tier('low')
    const low = h.graph().resources
    await h.gpu.tier('mid')
    await h.view('gi-samples')
    const reset = mean(await capture(1), 0)
    return {
      size,
      redTransfer: mean(red, 0) - mean(green, 0),
      greenTransfer: mean(green, 1) - mean(red, 1),
      drift,
      residual,
      accumulated,
      cut,
      edited,
      reset,
      lowHistory: 'lighting.history' in low || 'gi.history' in low || 'gi.diffuse' in low,
      errors: h.log().filter(s => s.includes('frame:')),
    }
  })
  console.log(results)
  assert.deepEqual(browser.errors, [])
  assert.deepEqual(results.errors, [])
  assert.deepEqual(results.size, [76, 44])
  assert(results.redTransfer > 1 && results.greenTransfer > 1, 'no diffuse color transfer')
  assert(results.drift < 3, 'unstable indirect lighting')
  assert(results.residual < 0.1, 'deleted wall still affects indirect light after 30 frames')
  assert(results.cut < 65, 'reused lighting behind the camera')
  assert(results.accumulated > 235 && results.edited < 65 && results.reset < 65, 'invalid GI history')
  assert(!results.lowHistory, 'low tier allocated bounce resources')
}
finally {
  await browser.close()
}
