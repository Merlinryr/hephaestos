import assert from 'node:assert/strict'
import { launch } from '../../tools/browser.mjs'

const b = await launch()
let page
async function open(query) {
  await page?.close()
  page = await b.open({
    scene: 'debug-room',
    passes: 'geometry.cull,deferred',
    tier: 'low',
    ...query,
  }, { width: 256, height: 256 })
  assert.equal(await page.evaluate(() => __heph.state().status), 'running', JSON.stringify(await page.evaluate(() => __heph.log())))
  return page
}
async function pixels(p, url) {
  return p.evaluate(async (src) => {
    const bitmap = await createImageBitmap(await (await fetch(src)).blob())
    const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    c.drawImage(bitmap, 0, 0)
    return Array.from(c.getImageData(0, 0, bitmap.width, bitmap.height).data)
  }, url)
}
function error(a, b) {
  assert.equal(a.length, b.length)
  return a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / (a.length * 0.75 * 255)
}
async function still(query) {
  const p = await open(query)
  const shot = await p.evaluate(() => {
    __heph.clock.reset()
    __heph.step(1)
    return __heph.capture()
  })
  return pixels(p, shot)
}
async function motion(taa) {
  const p = await open({ taa, shadow: 0 })
  const shot = await p.evaluate(() => {
    __heph.clock.reset()
    __heph.camera.set({
      mode: 'fly',
      position: [0, 0, 8],
      yaw: 0,
      pitch: 0,
      fovY: Math.PI / 2,
    })
    __heph.scene.load({
      entities: [
        {
          mesh: 'box',
          material: '#fffbfe',
          transform: {
            pos: [-2, 0, 0],
          },
        },
      ],
    })
    const h = __heph.scene.query()[0]
    const t = __heph.scene.get(h).transform
    for (let i = 0; i < 16; i++) {
      t.pos[0] = -2 + Math.min(i, 8) * 10 * 16 / 256
      __heph.scene.setTransform(h, t)
      __heph.step(1)
    }
    return __heph.capture()
  })
  return (await pixels(p, shot)).filter((_, i) => Math.abs(Math.floor(i / 1024) - 128) < 10 && (i >> 2) % 256 >= 84 && (i >> 2) % 256 <= 168)
}
async function resolve(scale) {
  const p = await open({ scale, shadow: 0 })
  const shot = await p.evaluate(() => {
    __heph.clock.reset()
    __heph.clock.resume()
    for (let i = 0; i < 15; i++)
      __heph.capture()
    return __heph.capture()
  })
  return pixels(p, shot)
}
// V6: jitter on (running clock); after a spawn, camera cut, resize or tier switch the first frame must match no-TAA (history rejected).
async function reset(taa, action) {
  const p = await open({ taa, shadow: 0 })
  await p.evaluate(() => {
    __heph.clock.reset()
    __heph.clock.resume()
    for (let i = 0; i < 8; i++)
      __heph.capture()
  })
  if (action === 'resize') {
    await p.setViewportSize({ width: 200, height: 160 })
    // The canvas resize lands on a later animation frame.
    await p.waitForFunction(() => document.querySelector('canvas').width === 200)
  }
  const shot = await p.evaluate(async (a) => {
    if (a === 'tier')
      await __heph.gpu.tier('mid')
    if (a === 'cut')
      __heph.camera.set({ yaw: 3 })
    if (a === 'spawn') {
      __heph.scene.load({
        entities: [
          {
            mesh: 'box',
            material: '#20ff40',
            transform: {
              pos: [0, 1, -1],
            },
          },
        ],
      })
    }
    return __heph.capture()
  }, action)
  return pixels(p, shot)
}
try {
  const room = { scene: 'gi-cornell-cottage', taa: 0 }
  const sky = await still({ ...room, ao: 0 })
  assert.equal((await page.evaluate(() => __heph.graph())).resources.ao, undefined)
  const shaded = await still(room)
  const delta = error(sky, shaded)
  console.log({ aoMeanAbsoluteRGB: delta })
  assert(delta > 0 && delta < 0.03, 'contact shading inactive or excessive')
  assert(shaded.every((v, i) => v <= sky[i] + 1), 'AO brightened the room')
  await page.setViewportSize({ width: 301, height: 173 })
  await page.waitForFunction(() => document.querySelector('canvas').width === 301)
  const ao = await page.evaluate(async () => {
    __heph.capture()
    const values = (await __heph.read('ao')).values.filter((_, i) => i % 4 === 0)
    return {
      count: values.length,
      min: Math.min(...values),
      max: Math.max(...values),
    }
  })
  console.log({ ao })
  assert.equal(ao.count, 301 * 173)
  assert(ao.min < 0.8 && ao.max >= 0.99, 'missing contacts or open surfaces')
  const history = {}
  for (const a of [
    'cut',
    'spawn',
    'resize',
    'tier',
  ])
    history[a] = error(await reset(1, a), await reset(0, a))
  console.log({ history })
  const trail = error(await motion(1), await motion(0))
  const upscale = error(await resolve(1), await resolve(0.5))
  const query = { scene: 'shadow-thin-walls', hour: 8 }
  const base = await still(query)
  const mask = error(base, await still({ ...query, mask: 0 }))
  const contact = error(base, await still({ ...query, contact: 0 }))
  console.log({ trail, upscale, mask, contact })
  // M08 V6: the SDSM reduction keeps the reverse-Z nearest (largest) and farthest (smallest non-sky) depth of the frame.
  const range = await (await open({ ...query, taa: 0 })).evaluate(async () => {
    __heph.clock.reset()
    __heph.step(1)
    const depth = (await __heph.read('depth')).values.filter(v => v > 0)
    const [near, far] = (await __heph.read('sun.range')).values
    return {
      got: Array.from(new Float32Array(new Uint32Array([near, ~far >>> 0]).buffer)),
      want: [
        depth.reduce((a, v) => Math.max(a, v)),
        depth.reduce((a, v) => Math.min(a, v)),
      ],
    }
  })
  console.log({ range })
  assert.deepEqual(range.got, range.want, 'SDSM reverse-Z extrema')
  const p = await open({ scene: 'cottage' })
  const crawl = await p.evaluate(async () => {
    __heph.clock.reset()
    __heph.hour(15)
    __heph.step(1)
    const visibility = (await __heph.read('sun.visibility')).values
    const ctx = new OffscreenCanvas(256, 256).getContext('2d')
    let old
    let delta = 0
    let samples = 0
    for (let i = 0; i <= 120; i++) {
      __heph.hour(15 + i / 1200)
      __heph.step(1)
      const image = await createImageBitmap(await (await fetch(__heph.capture())).blob())
      ctx.drawImage(image, 0, 0)
      image.close()
      const a = ctx.getImageData(0, 0, 256, 256).data
      if (old) {
        for (let j = 0; j < a.length; j += 4) {
          if (visibility[j] >= 0.5)
            continue
          delta += Math.abs((a[j] - old[j]) * 0.2126 + (a[j + 1] - old[j + 1]) * 0.7152 + (a[j + 2] - old[j + 2]) * 0.0722)
          samples++
        }
      }
      old = a
    }
    return { samples, mean: delta / samples }
  })
  console.log({ crawl })
  assert(crawl.samples > 0 && crawl.mean <= 1, 'sun crawl')
  for (const view of [
    'albedo',
    'roughness',
    'material',
    'velocity',
    'shadow',
    'cascades',
    'lit',
  ]) {
    await p.evaluate(async (v) => {
      await __heph.view(v)
      __heph.capture()
    }, view)
  }
  await p.setViewportSize({ width: 301, height: 173 })
  await p.evaluate(async () => {
    __heph.camera.set({ yaw: 3 })
    await __heph.gpu.tier('mid')
    __heph.capture()
  })
  const state = await p.evaluate(() => __heph.graph())
  assert.equal(state.resources['hdr.opaque'], undefined)
  assert.equal(state.resources['lighting.history'], undefined)
  assert.deepEqual(b.errors, [])
  assert(trail <= 2 / 255, 'ghost trail')
  assert(mask <= 0.001, 'receiver masking')
  assert(contact > 0, 'contact shadows inactive')
  assert(upscale <= 0.02, 'TAAU')
  // Without rejection: cut 0.0030, spawn 0.0010, resize 0.0029, tier 0.0034; with it 0.0015, 0.0003, 0.0015, 0.0007 (clipping hides most of a ghost).
  assert(history.cut <= 0.0023 && history.spawn <= 0.0006 && history.resize <= 0.0022 && history.tier <= 0.002, 'history reset')
}
finally {
  console.log(b.errors.slice(0, 3))
  await b.close()
}
