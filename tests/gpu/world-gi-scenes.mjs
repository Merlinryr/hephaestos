import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { launch } from '../../tools/browser.mjs'

const browser = await launch()
try {
  for (const scene of [
    'cottage',
    'glb-roof',
    'bricks-wall',
    'shadow-thin-walls',
    'material-sphere-grid',
  ]) {
    const page = await browser.open({
      scene,
      gi: 'rc',
      tier: 'low',
      caps: 'min',
    }, { width: 800, height: 450 })
    const info = await page.evaluate(async () => {
      const h = __heph
      if (h.state().status !== 'running')
        throw new Error(h.log().join('\n'))
      await h.frames(8)
      const png = h.capture()
      const original = h.scene.save()
      // Force arena growth and a rotated hierarchy, then remove all geometry and repopulate.
      const copy = original.entities.find(e => e.mesh !== undefined && e.parent === undefined)
      if (!copy)
        throw new Error('Empty fixture')
      const children = Array.from({ length: 1100 }, (_, i) => ({
        ...copy,
        parent: 0,
        transform: {
          scale: 0.01,
          pos: [i * 0.01, 0, 0],
        },
      }))
      h.scene.load({
        entities: [
          {
            ...copy,
            transform: {
              rot: [0.6, 0, 0, 0.8],
            },
          },
          ...children,
        ],
      })
      await h.frames(2)
      h.scene.load({ entities: [] })
      await h.frames(2)
      h.scene.load(original)
      await h.frames(8)
      return {
        png,
        passes: h.graph().passes.map(p => p.name),
        errors: h.log().filter(s => s.includes('error:')),
        count: original.entities.length,
      }
    })
    console.log(scene, info.count)
    assert.ok(info.passes.includes('gi.voxels') && info.passes.includes('gi.far'))
    assert.deepEqual(info.errors, [])
    if (process.argv.includes('--save'))
      writeFileSync(`bench/${scene}-world.png`, Buffer.from(info.png.split(',')[1], 'base64'))
    if (scene === 'cottage') {
      await page.evaluate(() => {
        const begin = GPUCommandEncoder.prototype.beginComputePass
        window.rebuilds = 0
        GPUCommandEncoder.prototype.beginComputePass = function (desc) {
          if (desc?.label === 'gi.voxels')
            window.rebuilds++
          return begin.call(this, desc)
        }
      })
      await page.setViewportSize({ width: 640, height: 360 })
      const counts = await page.evaluate(async () => {
        const h = __heph
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        h.step()
        const width = document.querySelector('canvas').width
        const resized = window.rebuilds
        h.clock.reset()
        h.step()
        return [width, resized, window.rebuilds]
      })
      assert.deepEqual(counts, [640, 0, 1])
    }
    await page.close()
  }
  assert.deepEqual(browser.errors, [])
}
finally {
  await browser.close()
}
