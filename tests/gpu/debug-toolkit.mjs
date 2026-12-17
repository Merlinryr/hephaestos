// pnpm test:debug: M05 V2–V4 through real pointer and keyboard input on the debug room (SwiftShader, 512×384).
import { launch } from '../../tools/browser.mjs'

const b = await launch(['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader'])
const page = await b.open({ scene: 'debug-room' }, { width: 512, height: 384 })
const $ = (fn, arg) => page.evaluate(fn, arg)
const settle = () => page.waitForTimeout(400)
let failed = false
function check(ok, name, detail = '') {
  failed ||= !ok
  console.log(`${ok ? '✓' : '✗'} ${name}${detail && `: ${detail}`}`)
}

// The gizmo target: the last entity of debug-room.json.
const h = await $(() => __heph.scene.query().at(-1))

// V4: clicking an instance selects it.
await $(x => __heph.select(x), h)
const [cx, cy] = (await $(() => __heph.gizmo.get())).screen
await $(() => __heph.select())
await page.mouse.click(cx, cy)
await settle()
check(await $(() => __heph.state().selection) === h, 'V4 click selects the instance', `selection ${await $(() => __heph.state().selection)}, expected ${h}`)

// V2: drag the translate gizmo's X axis by 100 px, then undo.
await $(() => __heph.gizmo.set({ mode: 'translate', space: 'world', snap: false }))
const before = (await $(x => __heph.scene.get(x), h)).transform
const g = await $(() => __heph.gizmo.get())
const [hx, hy] = g.handles.x
const len = Math.hypot(hx - g.screen[0], hy - g.screen[1])
const [dx, dy] = [(hx - g.screen[0]) / len * 100, (hy - g.screen[1]) / len * 100]
await page.mouse.move(hx, hy)
await page.mouse.down()
// A frame between moves lets the world matrix follow, as in a real drag.
const xs = []
for (let i = 1; i <= 10; i++) {
  await page.mouse.move(hx + dx * i / 10, hy + dy * i / 10)
  await $(() => new Promise(requestAnimationFrame))
  xs.push((await $(x => __heph.scene.get(x), h)).transform.pos[0])
}
await page.mouse.up()
await settle()
const after = (await $(x => __heph.scene.get(x), h)).transform
const steps = xs.map((x, i) => x - (xs[i - 1] ?? before.pos[0]))
check(steps.every(s => Math.abs(s - steps[0]) < Math.abs(steps[0]) * 0.25), 'V2 equal mouse steps move by equal amounts', steps.map(s => s.toFixed(3)).join(' '))
check(after.pos[0] !== before.pos[0] && after.pos[1] === before.pos[1] && after.pos[2] === before.pos[2] && JSON.stringify(after.rot) === JSON.stringify(before.rot), 'V2 X-axis drag moves along X only', `x ${before.pos[0]} → ${after.pos[0]}, y ${after.pos[1]}, z ${after.pos[2]}`)
check(await $(x => __heph.state().selection === x, h), 'V2 the drag keeps the selection')
await $(() => __heph.scene.undo())
check(JSON.stringify((await $(x => __heph.scene.get(x), h)).transform) === JSON.stringify(before), 'V2 one undo restores the transform exactly')

// V3: camera.set then get round-trips; orbit ↔ fly (Tab) keeps the position.
const cam = {
  mode: 'orbit',
  target: [1, 0.5, -2],
  yaw: 1.1,
  pitch: -0.35,
  distance: 9,
  fovY: 0.9,
  near: 0.05,
}
await $(c => __heph.camera.set(c), cam)
await settle()
const got = await $(() => __heph.camera.get())
check(Object.keys(cam).every(k => JSON.stringify(got[k]) === JSON.stringify(cam[k])), 'V3 camera.set → camera.get round-trips')
const at = got.position
await page.keyboard.press('Tab')
await settle()
const fly = await $(() => __heph.camera.get())
await page.keyboard.press('Tab')
await settle()
const orbit = await $(() => __heph.camera.get())
const jump = Math.max(...[fly, orbit].flatMap(c => c.position.map((v, i) => Math.abs(v - at[i]))))
check(fly.mode === 'fly' && orbit.mode === 'orbit' && jump < 1e-9, 'V3 orbit → fly → orbit with no position change', `modes ${fly.mode}/${orbit.mode}, max jump ${jump}`)

// M06 R1: a mesh added after the first upload grows the arena, then is drawn and picked, also after a device loss.
const added = await $(({ position, target }) => {
  const p = [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ].flat()
  const mesh = __heph.scene.addMesh({
    positions: Float32Array.from(p),
    normals: Float32Array.from(p, c => c / Math.sqrt(3)),
    lods: [
      Uint32Array.of(0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2),
    ],
  })
  const d = Math.hypot(...target.map((t, i) => t - position[i]))
  const pos = position.map((c, i) => c + (target[i] - c) * 0.3)
  return {
    mesh,
    h: __heph.scene.spawn({
      mesh,
      transform: {
        pos,
        rot: [0, 0, 0, 1],
        scale: d * 0.03,
      },
    }),
  }
}, await $(() => __heph.camera.get()))
await settle()
check(added.mesh === 4 && await $(() => __heph.pick(256, 192)) === added.h, 'M06 R1 a mesh added at runtime is drawn and picked', `mesh ${added.mesh}`)
await $(() => __heph.gpu.loseDevice())
await page.waitForFunction(() => __heph.state().status === 'running', null, { timeout: 2000 })
await settle()
check(await $(() => __heph.pick(256, 192)) === added.h, 'M06 R1 it is still picked after a device loss')

check(!b.errors.length, 'no console errors', b.errors.join(' | '))
await b.close()
process.exit(failed ? 1 : 0)
