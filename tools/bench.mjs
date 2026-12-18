// pnpm bench [scene | all] [--profile=dev] [--runs=3] [--warmup=120] [--frames=300] [--tier=high] [--moving] [--geometry] [--deferred] [--gi=0|1|rc|probes] [--gate]
// Real adapter, 1080p. Per scene: cold start, then isolated runs (serialized frames, scale 1) in alternating scene order, raw CPU and
// per-pass GPU samples, tracked GPU memory. --moving adds a throughput run with the loop, clock and DRS live.
// Writes bench/reports/<device>/<commit>[-dirty]/<scene>.json. --gate exits 1 unless every scene passes (tools/gate.mjs).
import { execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { TEXEL_BYTES } from '../packages/engine/src/gpu/conventions.ts'
import { launch } from './browser.mjs'
import { gate, group, summary } from './gate.mjs'
import { geometryTiming } from './geometry-timing.mjs'

// Scenes with GPU passes. clear and graph-overhead (no-op passes, mostly zero-length timestamps) are CPU-only benches, run by name.
const ALL = [
  'graph-basic',
  'debug-lines',
  'bricks-1m',
  'bricks-occlusion',
]
const args = process.argv.slice(2)
const opt = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? d
const arg = args.find(a => !a.startsWith('--')) ?? 'clear'
const scenes = arg === 'all'
  ? ALL
  : [arg]
const [runs, warmup, frames] = [+opt('runs', 3), +opt('warmup', 120), +opt('frames', 300)]
// Pinned: the startup tier benchmark picks differently under load (ACCEPTANCE isolation).
const deferred = args.includes('--deferred')
const replay = opt('replay', '')
if (!['', 'pan', 'sun'].includes(replay))
  throw new Error('--replay expects pan or sun')
const gi = opt('gi')
if (gi !== undefined && !['0', '1', 'rc', 'probes'].includes(gi))
  throw new Error('--gi expects 0, 1, rc or probes')
const tier = opt('tier', 'high')
const name = opt('profile', 'dev')
const profiles = JSON.parse(readFileSync(new URL('../bench/profiles.json', import.meta.url), 'utf8'))
if (!profiles[name])
  throw new Error(`unknown profile ${name}`)
const git = c => execSync(`git ${c}`, { encoding: 'utf8' }).trim()
const build = {
  commit: git('rev-parse --short HEAD'),
  dirty: git('status --porcelain') !== '',
}
const slug = s => (s || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-')
const output = [1920, 1080]

// Page init: wraps WebGPU to track live bytes of every buffer and texture, profiler readbacks (raw per-pass timestamps) and frame encoders.
function hooks(texel) {
  if (!globalThis.GPUDevice)
    return
  const live = new Map()
  const unknown = new Set()
  let bytes = 0
  let peak = 0
  let stamps = []
  let encoded = 0
  let device
  const wrap = (proto, k, f) => {
    const o = proto[k]
    proto[k] = function (...a) {
      return f.call(this, o.apply(this, a), ...a)
    }
  }
  const add = (o, n) => {
    live.set(o, n)
    bytes += n
    peak = Math.max(peak, bytes)
    return o
  }
  wrap(GPUDevice.prototype, 'createBuffer', (b, d) => add(b, d.size))
  // shortcut: 3D mips counted as layers (overestimates), compressed formats unknown; extend TEXEL_BYTES when the engine uses them.
  wrap(GPUDevice.prototype, 'createTexture', (t) => {
    let n = 0
    for (let k = 0; k < t.mipLevelCount; k++)
      n += Math.max(1, t.width >> k) * Math.max(1, t.height >> k)
    if (!texel[t.format])
      unknown.add(t.format)
    return add(t, n * t.depthOrArrayLayers * t.sampleCount * (texel[t.format] ?? 0))
  })
  for (const proto of [GPUBuffer.prototype, GPUTexture.prototype]) {
    wrap(proto, 'destroy', function (r) {
      bytes -= live.get(this) ?? 0
      live.delete(this)
      return r
    })
  }
  wrap(GPUBuffer.prototype, 'getMappedRange', function (r) {
    if (this.label.startsWith('profiler/read'))
      stamps.push(new BigInt64Array(r.slice(0)))
    return r
  })
  wrap(GPUDevice.prototype, 'createCommandEncoder', function (e, d) {
    if (d?.label === 'frame/encoder') {
      device = this
      encoded++
    }
    return e
  })
  globalThis.__bench = {
    reset() {
      stamps = []
      encoded = 0
    },
    drain: () => device?.queue.onSubmittedWorkDone(),
    encoded: () => encoded,
    memory: () => ({
      liveBytes: bytes,
      peakBytes: peak,
      buffers: [
        ...live.keys(),
      ].filter(o => o instanceof GPUBuffer).length,
      textures: [
        ...live.keys(),
      ].filter(o => o instanceof GPUTexture).length,
      unknownFormats: [...unknown],
    }),
    // Same rules as the profiler: a readback with a different pass count or no elapsed time is untimed.
    gpu(names) {
      const gpuMs = Object.fromEntries(['frame', ...names].map(n => [n, []]))
      let untimed = 0
      for (const t of stamps) {
        const ms = (a, b) => Number(t[b] - t[a]) / 1e6
        if (t.length !== names.length + 1 || ms(0, names.length) <= 0) {
          untimed++
          continue
        }
        names.forEach((n, i) => gpuMs[n].push(Math.max(0, ms(i, i + 1))))
        gpuMs.frame.push(ms(0, names.length))
      }
      return { gpuMs, untimed }
    },
  }
}

async function isolated(page) {
  return page.evaluate(async ({ warmup, frames, replay }) => {
    await __heph.frames(warmup)
    globalThis.__bench.reset()
    const cpuMs = []
    if (replay) {
      const { yaw } = __heph.camera.get()
      for (let i = 0; i < frames; i++) {
        const phase = i * Math.PI * 2 / frames
        __heph.camera.set({ yaw: yaw - 0.6 * Math.sin(phase) })
        if (replay === 'sun')
          __heph.hour(8 + i / frames)
        cpuMs.push(...(await __heph.frames(1)).cpuMs)
      }
      __heph.camera.set({ yaw })
      if (replay === 'sun')
        __heph.hour(8)
    }
    else {
      cpuMs.push(...(await __heph.frames(frames)).cpuMs)
    }
    const passes = __heph.graph().passes.map(p => p.name)
    return {
      cpuMs,
      passes,
      renderScale: __heph.state().renderScale,
      ...globalThis.__bench.gpu(passes),
    }
  }, { warmup, frames, replay })
}

// Frames encoded per second until the queue drains; rAF intervals are a pacing proxy. CPU per frame is not exposed by the loop.
async function moving(page) {
  return page.evaluate(async ({ warmup, frames, replay }) => {
    const yaw = replay
      ? __heph.camera.get().yaw
      : 0
    __heph.clock.resume()
    const raf = n => new Promise((resolve) => {
      const ms = []
      const scale = []
      let last = performance.now()
      const tick = (t) => {
        if (replay) {
          __heph.camera.set({ yaw: yaw - 0.6 * Math.sin(ms.length * Math.PI * 2 / n) })
          if (replay === 'sun')
            __heph.hour(8 + ms.length / n)
        }
        ms.push(t - last)
        scale.push(__heph.state().renderScale)
        last = t
        if (ms.length < n)
          requestAnimationFrame(tick)
        else
          resolve({ ms, scale })
      }
      requestAnimationFrame(tick)
    })
    await raf(warmup)
    globalThis.__bench.reset()
    const t0 = performance.now()
    const { ms, scale } = await raf(frames)
    await globalThis.__bench.drain()
    const elapsedMs = performance.now() - t0
    const passes = __heph.graph().passes.map(p => p.name)
    return {
      frames: globalThis.__bench.encoded(),
      elapsedMs,
      fps: globalThis.__bench.encoded() / elapsedMs * 1000,
      rafMs: ms,
      renderScale: [
        Math.min(...scale),
        Math.max(...scale),
      ],
      cpuMsRollingMedian: __heph.profile().frame.cpuMs,
      ...globalThis.__bench.gpu(passes),
    }
  }, { warmup, frames, replay })
}

// Developer features stop timestamp queries being quantized to 100 µs.
const flags = ['--enable-webgpu-developer-features']
const b = await launch(flags)
function query(scene) {
  return {
    scene,
    ...(deferred && { passes: 'geometry.cull,deferred' }),
    ...(gi !== undefined && { gi }),
    ...(tier && { tier }),
  }
}
async function open(scene) {
  const t0 = performance.now()
  const page = await b.open(query(scene), { width: output[0], height: output[1] }, [hooks, TEXEL_BYTES])
  const { status } = await page.evaluate(() => __heph.state())
  if (status !== 'running')
    throw new Error(`${scene}: engine ${status}\n  ${(await page.evaluate(() => __heph.log())).join('\n  ')}`)
  return { page, coldStartMs: performance.now() - t0 }
}

let failed = false
const reports = Object.fromEntries(scenes.map(s => [
  s,
  { runs: [] },
]))
try {
  for (let r = 0; r < runs; r++) {
    for (const scene of r % 2
      ? [...scenes].reverse()
      : scenes) {
      const rep = reports[scene]
      if (rep.error)
        continue
      // A scene that fails to start or measure is missing evidence for the gate, not a reason to drop the other scenes.
      try {
        await measure(scene, rep, r)
      }
      catch (e) {
        rep.error = e.message
      }
    }
  }
}
finally {
  await b.close()
}

async function measure(scene, rep, r) {
  const { page, coldStartMs } = await open(scene)
  const { passes, renderScale, ...run } = await isolated(page)
  rep.runs.push({ order: r, coldStartMs, ...run })
  Object.assign(rep, { passes, renderScale })
  if (r === runs - 1) {
    rep.caps = await page.evaluate(() => __heph.gpu.caps())
    rep.tier = rep.caps.tier
    rep.browser = await page.evaluate(() => navigator.userAgent)
    rep.memory = {
      ...await page.evaluate(() => globalThis.__bench.memory()),
      graphBytes: await page.evaluate(() => __heph.graph().memoryBytes),
      untracked: 'canvas swap chain, browser and driver memory: unknown',
    }
    if (args.includes('--moving'))
      rep.moving = await moving(page)
    if (args.includes('--geometry'))
      rep.geometry = await page.evaluate(geometryTiming)
  }
  await page.close()
}
for (const [scene, rep] of Object.entries(reports)) {
  if (rep.error) {
    console.error(`✗ ${scene}: no evidence, ${rep.error}`)
    failed = true
    continue
  }
  const { adapter, features, mode, timestampNs } = rep.caps
  const device = { id: `chromium-${slug(adapter.vendor)}-${slug(adapter.architecture)}`, ...adapter, browser: rep.browser }
  const report = {
    scene,
    sceneHash: createHash('sha256').update(readFileSync(new URL(`../apps/playground/scenes/${scene}.json`, import.meta.url))).digest('hex').slice(0, 12),
    profile: name,
    build,
    device,
    date: new Date().toISOString(),
    mode: 'isolated',
    timing: {
      source: features.includes('timestamp-query')
        ? 'timestamp'
        : 'queue-elapsed',
      resolutionNs: timestampNs,
      flags,
    },
    output,
    dpr: 1,
    renderScale: rep.renderScale,
    tier: rep.tier,
    replay,
    preset: {
      tier: rep.tier,
      caps: mode,
      passes: rep.passes,
      ...(gi !== undefined && {
        gi: gi === '1' || gi === '0'
          ? gi === '1'
          : gi,
      }),
    },
    features,
    warmup,
    frames,
    passes: rep.passes,
    runs: rep.runs,
    memory: rep.memory,
    moving: rep.moving,
    geometry: rep.geometry,
  }
  report.stats = rep.runs.map(run => ({
    coldStartMs: +run.coldStartMs.toFixed(1),
    cpu: summary(run.cpuMs),
    gpu: Object.fromEntries(Object.entries(run.gpuMs).map(([n, v]) => [
      n,
      summary(v),
    ])),
    ...Object.fromEntries(Object.keys(profiles[name].passes ?? {}).map(p => [
      p,
      summary(group(run, rep.passes, p) ?? []),
    ])),
  }))
  report.gate = gate(report, profiles)
  const dir = new URL(`../bench/reports/${device.id}/${build.commit}${build.dirty ? '-dirty' : ''}/`, import.meta.url)
  mkdirSync(dir, { recursive: true })
  const variant = gi === undefined
    ? ''
    : `-gi${gi}`
  writeFileSync(new URL(`${scene}${deferred ? '-deferred' : ''}${variant}${replay
    ? `-${replay}`
    : ''}.json`, dir), `${JSON.stringify(report)}\n`)

  const f = ms => ms == null
    ? 'n/a'
    : ms.toFixed(3)
  console.log(`${scene} [${device.id} ${build.commit}${build.dirty ? '-dirty' : ''}, ${report.timing.source}, ${runs}×${frames} frames, tier ${rep.tier}]`)
  for (const s of report.stats)
    console.log(`  cold ${s.coldStartMs} ms · cpu ${f(s.cpu.median)}/${f(s.cpu.p95)} · gpu ${f(s.gpu.frame.median)}/${f(s.gpu.frame.p95)} ms (median/p95)`)
  for (const n of rep.passes)
    console.log(`  ${n}: ${report.stats.map(s => `${f(s.gpu[n].median)}/${f(s.gpu[n].p95)}`).join(' · ')}`)
  console.log(`  memory ${(rep.memory.liveBytes / 2 ** 20).toFixed(2)} MiB live, ${(rep.memory.peakBytes / 2 ** 20).toFixed(2)} MiB peak (graph ${(rep.memory.graphBytes / 2 ** 20).toFixed(2)} MiB)`)
  if (rep.moving)
    console.log(`  moving: ${rep.moving.fps.toFixed(1)} fps, scale ${rep.moving.renderScale.join('–')}`)
  console.log(`  gate ${report.gate.status}: ${report.gate.checks.map(c => `${c.status} ${c.check}: ${c.detail}`).join('; ') || 'all checks pass'}`)
  failed ||= report.gate.status !== 'pass'
}
if (args.includes('--gate') && failed) {
  console.error('✗ gate: not every scene passed')
  process.exit(1)
}
