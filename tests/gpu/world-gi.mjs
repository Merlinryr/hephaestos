import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { launch } from '../../tools/browser.mjs'

const browser = await launch()
try {
  for (const gi of ['probes', 'rc']) {
    const page = await browser.open({
      scene: 'gi-cornell-cottage',
      tier: process.argv.includes('--low')
        ? 'low'
        : 'mid',
      gi,
      scale: 1,
      taa: 0,
    }, { width: 602, height: 346 })
    const result = await page.evaluate(async () => {
      const h = __heph
      if (h.state().status === 'error')
        throw new Error(h.log().join('\n'))
      h.clock.pause()
      const scene = h.scene.save()
      const canvas = new OffscreenCanvas(301, 173).getContext('2d')
      const capture = async (x = 89) => {
        h.step()
        const url = h.capture()
        const image = await createImageBitmap(await (await fetch(url)).blob())
        canvas.drawImage(image, 0, 0, 301, 173)
        image.close()
        const data = canvas.getImageData(x, 49, 39, 22).data
        return [0, 1, 2].map(c => data.filter((_, i) => i % 4 === c).reduce((a, b) => a + b, 0) / (39 * 22))
      }
      const initial = await capture()
      const png = h.capture()
      const passes = []
      const begin = GPUCommandEncoder.prototype.beginComputePass
      GPUCommandEncoder.prototype.beginComputePass = function (desc) {
        if ([
          'gi.volume',
          'gi.voxels',
          'gi.probes',
          'gi.far',
          'gi.pack',
        ].includes(desc?.label)) {
          passes.push(desc.label)
        }
        return begin.call(this, desc)
      }
      for (let i = 0; i < 32; i++) {
        h.camera.set({ yaw: scene.camera.yaw + Math.sin(i / 10) })
        h.step()
      }
      h.camera.set(scene.camera)
      const returned = await capture()
      const panPasses = passes.splice(0)
      const wall = scene.entities.find(e => e.transform.pos[0] === -2.125)
      wall.material = 0x00FF00
      h.scene.load(scene)
      const green = await capture()
      h.scene.load({
        ...scene,
        entities: scene.entities.filter(e => e !== wall),
      })
      const removed = await capture()
      const editPasses = passes.splice(0)
      h.hour(18)
      const dusk = await capture()
      const sunPasses = passes.splice(0)
      h.hour(17.9999)
      h.step()
      h.hour(17.9998)
      h.step()
      const smallSteps = passes.splice(0)
      h.step()
      const settled = passes.splice(0)
      GPUCommandEncoder.prototype.beginComputePass = begin
      // Isolate the right-hand receiver from a saturated emitter in the left chamber.
      h.hour(8)
      const divider = structuredClone(wall)
      divider.transform.pos[0] = 0.4
      divider.material = 0x888888
      const compare = async (partition) => {
        const sample = async (color) => {
          wall.material = color
          h.scene.load({
            entities: [
              ...scene.entities,
              ...partition,
            ],
          })
          h.camera.set({
            position: [0.65, 1.4, 1.7],
            yaw: 0,
            pitch: 0,
          })
          return capture(149)
        }
        const red = await sample(0x0F0000FF)
        const blue = await sample(0x0FFF0000)
        return Math.max(...red.map((value, i) => Math.abs(value - blue[i])))
      }
      const openTransfer = await compare([])
      const leak = await compare([divider])
      // Stack the 8 cm skirting boards at a non-aligned grid position.
      const skirting = scene.entities.find(e => Math.abs(e.transform.pos[0] + 1.97) < 0.001)
      const thinLeak = await compare(Array.from({ length: 22 }, (_, i) => ({
        ...skirting,
        transform: {
          pos: [0.33, 0.065 + i * 0.13, 0],
        },
      })))
      return {
        smallSteps,
        settled,
        panPasses,
        editPasses,
        sunPasses,
        thinLeak,
        openTransfer,
        leak,
        initial,
        returned,
        green,
        removed,
        dusk,
        png,
      }
    })
    const { png, ...metrics } = result
    console.log(gi, metrics)
    if (process.argv.includes('--save'))
      writeFileSync(`bench/${gi}.png`, Buffer.from(png.split(',')[1], 'base64'))
    assert.deepEqual(metrics.panPasses, [])
    assert.ok(metrics.smallSteps.filter(p => p === 'gi.pack').length <= 1)
    assert.ok(metrics.settled.includes('gi.pack'))
    assert.ok(metrics.editPasses.includes('gi.voxels'))
    assert.ok(metrics.sunPasses.includes('gi.probes'))
    assert.ok(!metrics.sunPasses.includes('gi.voxels'))
    assert.ok(metrics.openTransfer > 5)
    assert.ok(metrics.leak < 1)
    assert.ok(metrics.thinLeak < 1)
    assert.deepEqual(metrics.initial, metrics.returned)
    assert.ok(metrics.green[1] > metrics.initial[1])
    assert.notDeepEqual(metrics.green, metrics.removed)
    assert.notDeepEqual(metrics.dusk, metrics.removed)
    await page.close()
  }
  assert.deepEqual(browser.errors, [])
}
finally {
  await browser.close()
}
