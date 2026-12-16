# M02: GPU core

**State:** In progress
**Goal:** One thin TS layer that gets a device on any WebGPU browser, picks a quality tier, creates resources, shaders and pipelines, and survives errors and device loss.

## Relations
- Depends on: [M01](M01_FOUNDATIONS.md)
- Enables: [M04](M04_FRAME_GRAPH.md)
- Decisions: architecture D1, D2, D7, D8, §6 (optional features)

## Requirements
Lanes: `gpu` (all items). Runs in parallel with [M03](M03_RUST_CORE.md).

- [x] R1 [gpu]: `createGpu(canvas, opts)` requests the adapter (`powerPreference` from opts), then a device with only the optional features present: `timestamp-query`, `indirect-first-instance`, `shader-f16`, `float32-filterable`, `subgroups`, `rg11b10ufloat-renderable`. `--caps=min` requests none.
- [x] R2 [gpu]: `Caps` object frozen at startup: features set, limits used by the engine, `wgslLanguageFeatures`, adapter info (vendor, architecture). This is the single source every module reads; no module calls `adapter.features` itself.
- [x] R3 [gpu]: Tier resolution `'low' | 'mid' | 'high'` from caps plus a 30-frame startup microbenchmark (fill-rate + compute dispatch). An override comes from the URL `?tier=` or the `__heph` API. Tier is one value (D8).
- [x] R4 [gpu]: Canvas config: `getPreferredCanvasFormat()`, `alphaMode: 'opaque'`, DPR-aware size through `ResizeObserver` `devicePixelContentBoxSize`, capped by the tier's max output resolution.
- [x] R5 [gpu]: Resource helpers: `buffer(label, size, usage)`, `texture(label, desc)`, `sampler(key)` cached by descriptor key, and `upload(buffer, src, offset)` over `queue.writeBuffer`. Every resource requires a label.
- [x] R6 [gpu]: Growable GPU buffer (`GrowBuffer`) that doubles capacity, copies old content GPU-side, and bumps a `version` so dependent bind groups rebuild. Used later for instances and mesh arenas.
- [x] R7 [gpu]: Shader system. `.wgsl` files imported as strings through a Vite plugin. Preprocessor supports `#include "shared/x.wgsl"`, `#if NAME` / `#else` / `#endif`, and `#define`. Defines are built from `Caps` (`HAS_F16`, `HAS_SUBGROUPS`, `HAS_FIRST_INSTANCE`, `TIER_LOW|MID|HIGH`). Errors report original file and line.
- [x] R8 [gpu]: Pipeline cache keyed by (shader id, defines hash, target formats, state). Uses `createRenderPipelineAsync` / `createComputePipelineAsync`, explicit bind group layouts (no `'auto'`), and logs compile time per pipeline in dev.
- [x] R9 [gpu]: Errors. In dev, `pushErrorScope('validation')` around pipeline creation and once per frame. `device.onuncapturederror` routes to the engine log with the object label. `getCompilationInfo()` messages are mapped back to source lines.
- [x] R10 [gpu]: Device loss. `device.lost` sets status `'lost'`, then re-creates the device and calls each module's `restore()` hook. One retry, then status `'error'` with a user message.
- [x] R11 [gpu]: `shared/` WGSL includes: `layout.wgsl` (generated), `math.wgsl` (constants, quaternion rotate, octahedral normal encode/decode), `color.wgsl` (sRGB encode/decode, luminance), `hash.wgsl` (PCG u32 hash, blue-noise index helper). Load `shader-craft` for these.
- [x] R12 [gpu]: Capability probe: `pnpm caps` opens the playground and writes `bench/caps/<browser>-<adapter>.json` (features, limits, WGSL language features, timestamp resolution). It checks the unverified rows of architecture §1 and §6 on each device. Registers `__heph.gpu` (`caps()`, `loseDevice()`, `tier(name?)`).

## Verification (built right)
- [x] V1: `pnpm check` → Vitest covers the preprocessor (include, nested if, line mapping) and the sampler cache key.
- [x] V2: `pnpm test:gpu` and `pnpm test:gpu --caps=min` both pass the `gpu-smoke` scene (one compute pass writes a gradient, one render pass blits it). Golden matches.
- [x] V3: A test shader with a syntax error at `shared/math.wgsl:12` → the error message names `shared/math.wgsl:12`.
- [x] V4: `__heph.gpu.loseDevice()` (calls `device.destroy()`) → status goes `'lost'` then `'running'` within 2 s, and the smoke golden still passes after recovery.
- [x] V5: `__heph.gpu.caps()` lists features and tier. `?tier=low` forces `low`.
- [x] V6: `pnpm size` → `gpu/` adds ≤ 12 KB gz.

## Validation (built the right thing)
- [ ] VA1: Owner opens the playground on Chrome desktop, Safari 26 and one Android phone. Each shows the smoke scene and a tier that matches the device class.
- [ ] VA2: A lane agent in M06 creates a new compute pipeline using only the public `gpu/index.ts` surface and docs, with no edits to `gpu/`.

## Log
- 2026-12-16: Record created.
- 2026-12-16 [lead+gpu, branch `feat/m2-gpu-core`]: R1–R12 built. `pnpm check` exit 0 (Vitest: preprocessor include/nested if/line map, sampler key, canvas fit). `pnpm test:gpu` and `--caps=min` exit 0: `clear` and `gpu-smoke` mad 0.000%. `gpu-smoke` golden created with `--update` and checked by eye: an octahedral normal gradient, the same on SwiftShader and the real adapter. V3: `return v + * t;` on `shared/math.wgsl:12` gives status `error` and `shared/math.wgsl:12: error: …`. V4: `--lose` passes for both caps modes; on the real adapter `lost` → `running` takes 87 ms and the tier is kept. V5: `caps()` lists 7 features and the tier; `?tier=low` gives `low`; `tier('nope')` throws. V6: gpu 5.65 KB gz (≤ 12), core 8.12, agent 3.31. GrowBuffer was checked in the browser: 8 → 32 B, version 1, content copied GPU-side.
- 2026-12-16 [lead] notes:
  - R7: Vite's built-in `import.meta.glob(…, { query: '?raw' })` loads the `.wgsl` files, so no custom plugin was needed. It works the same in dev, Vitest and `pnpm size`. Shader ids are paths under `shaders/`, such as `debug/smoke.wgsl`. `#include` pulls each file in only once.
  - R3: tier is `low` on a fallback adapter (SwiftShader, no benchmark) or on mobile (§5). Otherwise a warm-up frame runs, then 30 frames in one submit. This machine (nvidia/lovelace) measures 1.3 ms/frame and gets `high`. The thresholds (high < 3 ms, mid < 10 ms) are a `shortcut:` for M14. The first version timed each frame with `onSubmittedWorkDone` and gave `low` on this GPU because of queue latency.
  - R10: `EngineModule { restore(gpu), encode(encoder, view) }`. `restore` runs at boot, after a device loss (new adapter and device, context reconfigured, caches keyed per device) and on `tier(name)`.
  - R12: `pnpm caps` runs without `--enable-unsafe-webgpu` (`launch(flags, { unsafe: false })`) and wrote `bench/caps/chromium-nvidia-lovelace.json`: all 6 optional features, 14 WGSL language features, timestamp step 65536 ns (GCD of gaps between passes ~1 ms apart), no `chromium-experimental-multi-draw-indirect`. With the flag, the step is 1024 ns and multi-draw-indirect appears, which confirms §1. Safari and Android: run `await __heph.gpu.caps()` in the console (VA1).
  - Smoke module lives in `debug/smoke.ts`, built on the public `gpu/` surface only (rehearses VA2).
  - `pnpm check` runs `vitest run --exclude '.claude/**'`: without it, Vitest also ran the M03 worktree's tests.
  - Runtime checks (scratch Playwright, real adapter): R4 `?tier=low` at 1920×1080 → canvas 1280×720, resize to 800×600 follows, `tier('high')` → 1920×1080. In headless at DPR 2, `devicePixelContentBoxSize` itself reports CSS pixels, so real HiDPI is left to VA1. R9: an invalid `createBuffer` logs `gpu error: … [BufferDescriptor "test/bad"]`. R10 failure: `requestAdapter` stubbed to null, then `loseDevice()` → `error`, and the page shows `Engine error: GPU device lost and could not be restored…` (new `onStop` option). Booting without `navigator.gpu` still shows the WebGPU message, with no console errors.
  - V3 was a manual run with no kept test.
  - Open: VA1 (owner, three devices), VA2 (M06 lane agent).
- 2026-12-16 [lead] re-verification on a clean worktree: `pnpm check` (6 Vitest, cargo), `pnpm size` (gpu 5.66 KB gz), `test:gpu` full, `--caps=min` and both with `--lose` all exit 0, mad 0.000%. V3 re-run by hand: still names `shared/math.wgsl:12`. V5 in headless Chromium: default `high` with 6 optional features, `?tier=low` → `low`, `tier('nope')` rejects. Still open: VA1, VA2, real HiDPI (R4), a kept V3 test.
- 2026-12-16 re-verification on `main` (6f020af): `pnpm check` exit 0, `pnpm size` gpu 5.71 KB gz, `test:gpu` full, `--caps=min` and `--lose` exit 0 on `clear` and `gpu-smoke`, mad 0.000%. V5 on SwiftShader: `caps().tier` `low`, `?tier=low` → `low`, no console errors. V3 not re-run. Still open: VA1, VA2.
