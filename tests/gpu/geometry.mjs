// pnpm test:geo: M06 R4–R6, R12 at an odd render size, on SwiftShader with full and min caps, then on the real adapter.
// SwiftShader grants 4 storage textures either way; a real GPU usually grants 8, which takes the 5-levels-per-dispatch path.
import { launch } from '../../tools/browser.mjs'

const SWIFTSHADER = ['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader']
let failed = false
const paths = new Set()
function check(ok, name, detail = '') {
  failed ||= !ok
  console.log(`${ok ? '✓' : '✗'} ${name}${detail && `: ${detail}`}`)
}

// The reference chain: each level is the min of a 2 × 2 footprint of the one below, reads outside it are near (1.0).
function reduce(src, w, h, W, H) {
  const at = (x, y) => x < w && y < h
    ? src[y * w + x]
    : 1
  return Float32Array.from({ length: W * H }, (_, i) => {
    const [x, y] = [i % W * 2, Math.floor(i / W) * 2]
    return Math.min(at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1))
  })
}

// Every page draws the scene's geometry and, as an exact reference, the solids' depth into `solids.depth`.
const open = (b, scene, caps) => b.open({ scene, caps, passes: 'debug.solids-ref,geometry.cull,debug.deferred,basic.post' }, { width: 301, height: 173 })
const GBUFFER = ['gbuffer.albedo', 'gbuffer.normal', 'gbuffer.velocity']
// One read at a time: each records its own frame.
function gbuffer(page) {
  return page.evaluate(async (names) => {
    const out = []
    for (const n of names) out.push((await __heph.read(n)).values)
    return out
  }, GBUFFER)
}
const runs = {}

// Final geometry `depth` (pass 1, then pass 2 on top) equals the solids' depth: nothing visible was culled.
async function sameDepth(page, name, extra = '') {
  const depth = await page.evaluate(() => __heph.read('solids.depth'))
  const geo = await page.evaluate(() => __heph.read('depth'))
  const diff = Math.max(...depth.values.map((v, i) => Math.abs(v - geo.values[i])))
  const covered = geo.values.filter(v => v > 0).length / geo.values.length
  check(!extra && diff === 0 && covered > 0.2, `${name}: geometry depth equals the solids' depth`, extra || `max diff ${diff}, ${(covered * 100).toFixed(1)}% covered`)
  return geo
}

for (const [flags, caps, run] of [
  [SWIFTSHADER, 'full', 'swiftshader'],
  [SWIFTSHADER, 'min', 'swiftshader min'],
  [[], 'full', 'real adapter'],
]) {
  const b = await launch(flags)
  const page = await open(b, 'bricks-wall', caps)
  const $ = (fn, arg) => page.evaluate(fn, arg)
  await $(() => {
    __heph.clock.reset()
    __heph.step(2)
  })
  // R6: every check below runs on the draw path this run takes.
  const path = (await $(() => __heph.gpu.caps())).features.includes('indirect-first-instance')
    ? 'firstInstance'
    : 'slot uniform'
  paths.add(path)
  console.log(`[${run}] draws per slot via ${path}`)
  const graph = await $(() => __heph.graph())
  const names = graph.passes.map(p => p.name)
  check(names.includes('geometry.prepass') && names.includes('geometry.hzb') && !graph.culled.length, `[${run}] prepass and HZB run`, `culled ${graph.culled.join(', ') || 'none'}`)

  // Pass 1 then pass 2 draw every visible instance: their depth is the solids' depth, so nothing visible was culled.
  const pre = await sameDepth(page, `[${run}] bricks-wall`)

  // R12: the G-buffer covers exactly the drawn depth.
  const [albedo] = await gbuffer(page)
  const covered = pre.values.map(v => v > 0)
  const mismatch = covered.filter((c, i) => c !== (albedo[i * 4 + 3] > 0)).length
  check(!mismatch, `[${run}] G-buffer coverage equals depth coverage`, `${mismatch} texels differ`)
  // The normals view reads the G-buffer here (debug-room, without one, keeps the depth path its goldens cover).
  const normalsView = await $(async () => {
    await __heph.view('normals')
    __heph.step()
    const pass = __heph.graph().passes.find(p => p.name === 'view.normals')
    await __heph.view('lit')
    return pass?.reads ?? []
  })
  check(normalsView.some(r => r.startsWith('gbuffer.normal')), `[${run}] normals view reads the G-buffer`, normalsView.join(', '))

  // Every HZB texel is the min of its footprint, at every level.
  const { size, bytes } = graph.resources.hzb
  let [src, w, h] = [
    Float32Array.from(pre.values),
    pre.width,
    pre.height,
  ]
  const levels = []
  const bad = []
  for (let m = 0; Math.max(size[0] >> m, size[1] >> m) >= 1; m++) {
    const [W, H] = [
      Math.max(1, size[0] >> m),
      Math.max(1, size[1] >> m),
    ]
    const ref = reduce(src, w, h, W, H)
    const got = await $(k => __heph.read('hzb', k), m)
    const wrong = got.values.filter((v, i) => v !== ref[i]).length
    if (got.width !== W || got.height !== H || wrong)
      bad.push(`mip ${m}: ${got.width}×${got.height}, ${wrong} wrong`)
    levels.push(got.values)
    ;[src, w, h] = [ref, W, H]
  }
  check(!bad.length && levels.length === 9, `[${run}] HZB ${size.join('×')}, ${levels.length} mips, each the min of its footprint`, bad.join('; ') || `${bytes} B`)
  const real = levels[0].filter(v => v > 0 && v < 1).length
  const perDispatch = (await $(() => __heph.log())).map(l => l.match(/geometry\.hzb: (\d) levels/)?.[1]).findLast(Boolean)
  const limit = (await $(() => __heph.gpu.caps())).limits.maxStorageTexturesPerShaderStage
  check(real > 0 && +perDispatch === Math.min(5, limit), `[${run}] HZB holds real depths, built ${perDispatch} levels per dispatch`, `${real} texels of mip 0 between far and near`)
  // A tetrahedron spawned now (a new mesh, so new slots) is not in last frame's set: pass 2 draws it in its first frame.
  const camera = await $(() => __heph.camera.get())
  // Page helpers: a tetrahedron mesh with `lods` LODs, and a point `d` m from the camera towards its target, `side` m to its right.
  await $(() => {
    const p = [
      [1, 1, 1],
      [1, -1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
    ].flat()
    globalThis.tetra = lods => __heph.scene.addMesh({
      positions: Float32Array.from(p),
      normals: Float32Array.from(p, c => c / Math.sqrt(3)),
      lods: Array.from({ length: lods }, () => Uint32Array.of(0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2)),
      ...lods > 1 && {
        lodSizes: [0.25, 0.08].slice(0, lods - 1),
      },
    })
    globalThis.at = (c, d, side) => {
      const dir = c.target.map((t, i) => t - c.position[i])
      const len = Math.hypot(...dir)
      const right = [-dir[2], 0, dir[0]].map(v => v / Math.hypot(dir[0], dir[2]))
      return c.position.map((p, i) => p + dir[i] / len * d + right[i] * side)
    }
  })
  const [before, same] = await $(async ({ camera }) => {
    const before = (await __heph.read('depth')).values
    __heph.scene.spawn({
      mesh: globalThis.tetra(1),
      transform: {
        pos: globalThis.at(camera, 2.7, 0),
        rot: [0, 0, 0, 1],
        scale: 1,
      },
    })
    const same = (await __heph.read('depth')).values
    __heph.scene.undo()
    return [
      before.length,
      same.filter((v, i) => v !== before[i]).length,
    ]
  }, { camera })
  check(same > before * 0.01, `[${run}] a new instance is drawn by pass 2 in its first frame`, `${same} texels changed`)

  // R12: a quad facing the camera at the screen centre, of a known colour: albedo, normal, and velocity still then panning.
  const quad = await $(async ({ camera, GBUFFER }) => {
    const dir = camera.target.map((t, i) => t - camera.position[i])
    const len = Math.hypot(...dir)
    const n = dir.map(v => -v / len)
    const right = [-dir[2], 0, dir[0]].map(v => v / Math.hypot(dir[0], dir[2]))
    const up = [n[1] * right[2] - n[2] * right[1], n[2] * right[0] - n[0] * right[2], n[0] * right[1] - n[1] * right[0]]
    const c = globalThis.at(camera, 1.5, 0)
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].flatMap(([a, b]) => c.map((v, i) => v + (right[i] * a + up[i] * b) * 0.3))
    // Both windings: back faces are culled, so exactly one triangle pair draws, with the normal facing the camera.
    const mesh = __heph.scene.addMesh({
      positions: Float32Array.from(corners),
      normals: Float32Array.from({ length: 12 }, (_, i) => n[i % 3]),
      lods: [
        Uint32Array.of(0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2),
      ],
    })
    const rgb = [200, 120, 40]
    __heph.scene.spawn({
      mesh,
      material: rgb[0] | rgb[1] << 8 | rgb[2] << 16 | 255 << 24,
      transform: {
        pos: [0, 0, 0],
        rot: [0, 0, 0, 1],
        scale: 1,
      },
    })
    __heph.step()
    __heph.step()
    const { width, height } = await __heph.read('depth')
    const center = Math.floor(height / 2) * width + Math.floor(width / 2)
    const at = async () => {
      const out = []
      for (const [k, g] of GBUFFER.entries()) {
        const n = [4, 4, 2][k]
        out.push((await __heph.read(g)).values.slice(center * n, (center + 1) * n))
      }
      return out
    }
    const still = await at()
    __heph.camera.set({
      position: camera.position.map((p, i) => p + right[i] * 0.05),
      target: camera.target.map((p, i) => p + right[i] * 0.05),
    })
    // The read renders the first frame after the pan.
    const panned = (await __heph.read('gbuffer.velocity')).values.slice(center * 2, center * 2 + 2)
    __heph.camera.set(camera)
    __heph.scene.undo()
    __heph.step()
    return { n, rgb, still, panned }
  }, { camera, GBUFFER })
  {
    const lin = (c) => {
      c /= 255
      return c <= 0.04045
        ? c / 12.92
        : ((c + 0.055) / 1.055) ** 2.4
    }
    const [alb, nrm, vel] = quad.still
    const albedoOk = quad.rgb.every((c, i) => Math.abs(alb[i] - lin(c)) <= 1 / 255) && alb[3] === 1
    const [ex, ey] = [nrm[0], nrm[1]].map(v => v / 65535 * 2 - 1)
    let d = [ex, ey, 1 - Math.abs(ex) - Math.abs(ey)]
    const t = Math.max(-d[2], 0)
    d = [d[0] + (d[0] >= 0
      ? -t
      : t), d[1] + (d[1] >= 0
      ? -t
      : t), d[2]]
    const l = Math.hypot(...d)
    const err = Math.max(...d.map((v, i) => Math.abs(v / l - quad.n[i])))
    check(albedoOk && err < 1e-3 && nrm[2] === 32768 && nrm[3] === 0, `[${run}] G-buffer albedo, normal, roughness and id of a known quad`, `albedo ${alb.map(v => v.toFixed(3))}, normal error ${err.toExponential(1)}`)
    const [px, py] = quad.panned
    check(vel[0] === 0 && vel[1] === 0 && px < 0 && Math.abs(py) < Math.abs(px) * 0.1, `[${run}] velocity 0 when still, towards the left when panning right`, `still ${vel}, panned ${px.toExponential(2)}, ${py.toExponential(2)}`)
  }

  // A small tetrahedron 6 m away behind a large one 3 m away is culled; undoing the occluder draws it again in that frame.
  const [occluded, uncovered] = await $(async ({ camera }) => {
    const mesh = globalThis.tetra(1)
    const hidden = __heph.scene.spawn({
      mesh,
      transform: {
        pos: globalThis.at(camera, 6, 1),
        rot: [0, 0, 0, 1],
        scale: 0.1,
      },
    })
    __heph.scene.spawn({
      mesh,
      transform: {
        pos: globalThis.at(camera, 3, 1),
        rot: [0, 0, 0, 1],
        scale: 1,
      },
    })
    // Frame 1 draws both in pass 2; frame 2 draws the occluder in pass 1, so the HZB holds it.
    __heph.step()
    __heph.step()
    const occluded = (await __heph.culling())[hidden & 0xFFFFFF]
    __heph.scene.undo()
    __heph.step()
    return [occluded, (await __heph.culling())[hidden & 0xFFFFFF]]
  }, { camera })
  check(occluded === 0, `[${run}] an instance behind an occluder is culled`, `flag ${occluded}`)
  await sameDepth(page, `[${run}] uncovered, it is drawn again`, uncovered > 0
    ? ''
    : `flag ${uncovered}`)

  // LOD from the projected sphere diameter over viewport height: LOD k + 1 below lodSizes[k] = [0.25, 0.08].
  const lods = await $(async ({ camera }) => {
    const mesh = globalThis.tetra(3)
    const placed = [
      [0.6, -1.5],
      [0.2, 0],
      [0.05, 1],
    ].map(([scale, side]) => {
      const pos = globalThis.at(camera, 5, side)
      const h = __heph.scene.spawn({
        mesh,
        transform: {
          pos,
          rot: [0, 0, 0, 1],
          scale,
        },
      })
      const size = Math.sqrt(3) * scale / Math.tan(camera.fovY / 2) / Math.hypot(...pos.map((c, i) => c - camera.position[i]))
      return { h, size }
    })
    __heph.step()
    const flags = await __heph.culling()
    return placed.map(({ h, size }) => ({
      size,
      lod: flags[h & 0xFFFFFF] - 1,
      expected: size < 0.08
        ? 2
        : size < 0.25
          ? 1
          : 0,
    }))
  }, { camera })
  check(lods.every(l => l.lod === l.expected) && new Set(lods.map(l => l.lod)).size === 3, `[${run}] LOD follows the thresholds`, lods.map(l => `${l.size.toFixed(3)} → ${l.lod}`).join(', '))
  // The three LODs share one index range: drawn from LOD 1 and 2 slots, the depth still equals the solids'.
  await sameDepth(page, `[${run}] LOD 1 and 2 are drawn`)

  // Behind the big wall, little is drawn and nothing visible is missing. The full scene only on the real adapter.
  for (const scene of run === 'real adapter'
    ? ['bricks-occlusion-golden', 'bricks-occlusion']
    : ['bricks-occlusion-golden']) {
    const p = await open(b, scene, caps)
    await p.evaluate(() => [1, 2, 3].forEach(() => __heph.step()))
    // R12: no draw-order dependence. A still frame rewrites the same G-buffer, whichever pass and atomic rank drew each id.
    const g1 = await gbuffer(p)
    await p.evaluate(() => __heph.step())
    const g2 = await gbuffer(p)
    const changed = g1.map((g, k) => g.filter((v, i) => v !== g2[k][i]).length)
    check(changed.every(c => !c), `[${run}] ${scene}: G-buffer identical across still frames`, `changed ${changed.join(', ')}`)
    if (scene === 'bricks-occlusion-golden')
      runs[run] = g2
    const flags = await p.evaluate(() => __heph.culling())
    const drawn = flags.filter(Boolean).length
    // The golden variant hides a smaller share: 4 short walls behind a 10 m one.
    check(drawn < flags.length * (scene.endsWith('golden')
      ? 0.4
      : 0.05), `[${run}] ${scene}: ${drawn} of ${flags.length} instance slots drawn`)
    await sameDepth(p, `[${run}] ${scene}`)
    await p.close()
  }

  if (b.errors.length)
    check(false, `[${run}] no console errors`, b.errors.join('\n  '))
  await b.close()
}
check(paths.size === 2, 'R6: both indirect draw paths ran', [...paths].join(', '))
// Same rasterizer, other draw path: the G-buffers match bit for bit.
const [full, min] = [runs.swiftshader, runs['swiftshader min']]
const differ = full.map((g, k) => g.filter((v, i) => v !== min[k][i]).length)
check(differ.every(d => !d), 'R12: bricks-occlusion-golden G-buffer equal on both draw paths', `differ ${differ.join(', ')}`)
process.exit(failed ? 1 : 0)
