# M02: GPU core

**State:** Planned
**Goal:** One thin TS layer that gets a device on any WebGPU browser, picks a quality tier, creates resources, shaders and pipelines, and survives errors and device loss.

## Relations
- Depends on: [M01](M01_FOUNDATIONS.md)
- Enables: [M04](M04_FRAME_GRAPH.md)
- Decisions: architecture D1, D2, D7, D8, §6 (optional features)

## Requirements
Lanes: `gpu` (all items). Runs in parallel with [M03](M03_RUST_CORE.md).

- [ ] R1 [gpu]: `createGpu(canvas, opts)` requests the adapter (`powerPreference` from opts), then a device with only the optional features present: `timestamp-query`, `indirect-first-instance`, `shader-f16`, `float32-filterable`, `subgroups`, `rg11b10ufloat-renderable`. `--caps=min` requests none.
- [ ] R2 [gpu]: `Caps` object frozen at startup: features set, limits used by the engine, `wgslLanguageFeatures`, adapter info (vendor, architecture). This is the single source every module reads; no module calls `adapter.features` itself.
- [ ] R3 [gpu]: Tier resolution `'low' | 'mid' | 'high'` from caps plus a 30-frame startup microbenchmark (fill-rate + compute dispatch). An override comes from the URL `?tier=` or the `__heph` API. Tier is one value (D8).
- [ ] R4 [gpu]: Canvas config: `getPreferredCanvasFormat()`, `alphaMode: 'opaque'`, DPR-aware size through `ResizeObserver` `devicePixelContentBoxSize`, capped by the tier's max output resolution.
- [ ] R5 [gpu]: Resource helpers: `buffer(label, size, usage)`, `texture(label, desc)`, `sampler(key)` cached by descriptor key, and `upload(buffer, src, offset)` over `queue.writeBuffer`. Every resource requires a label.
- [ ] R6 [gpu]: Growable GPU buffer (`GrowBuffer`) that doubles capacity, copies old content GPU-side, and bumps a `version` so dependent bind groups rebuild. Used later for instances and mesh arenas.
- [ ] R7 [gpu]: Shader system. `.wgsl` files imported as strings through a Vite plugin. Preprocessor supports `#include "shared/x.wgsl"`, `#if NAME` / `#else` / `#endif`, and `#define`. Defines are built from `Caps` (`HAS_F16`, `HAS_SUBGROUPS`, `HAS_FIRST_INSTANCE`, `TIER_LOW|MID|HIGH`). Errors report original file and line.
- [ ] R8 [gpu]: Pipeline cache keyed by (shader id, defines hash, target formats, state). Uses `createRenderPipelineAsync` / `createComputePipelineAsync`, explicit bind group layouts (no `'auto'`), and logs compile time per pipeline in dev.
- [ ] R9 [gpu]: Errors. In dev, `pushErrorScope('validation')` around pipeline creation and once per frame. `device.onuncapturederror` routes to the engine log with the object label. `getCompilationInfo()` messages are mapped back to source lines.
- [ ] R10 [gpu]: Device loss. `device.lost` sets status `'lost'`, then re-creates the device and calls each module's `restore()` hook. One retry, then status `'error'` with a user message.
- [ ] R11 [gpu]: `shared/` WGSL includes: `layout.wgsl` (generated), `math.wgsl` (constants, quaternion rotate, octahedral normal encode/decode), `color.wgsl` (sRGB encode/decode, luminance), `hash.wgsl` (PCG u32 hash, blue-noise index helper). Load `shader-craft` for these.
- [ ] R12 [gpu]: Capability probe: `pnpm caps` opens the playground and writes `bench/caps/<browser>-<adapter>.json` (features, limits, WGSL language features, timestamp resolution). It checks the unverified rows of architecture §1 and §6 on each device. Registers `__heph.gpu` (`caps()`, `loseDevice()`, `tier(name?)`).

## Verification (built right)
- [ ] V1: `pnpm check` → Vitest covers the preprocessor (include, nested if, line mapping) and the sampler cache key.
- [ ] V2: `pnpm test:gpu` and `pnpm test:gpu --caps=min` both pass the `gpu-smoke` scene (one compute pass writes a gradient, one render pass blits it). Golden matches.
- [ ] V3: A test shader with a syntax error at `shared/math.wgsl:12` → the error message names `shared/math.wgsl:12`.
- [ ] V4: `__heph.gpu.loseDevice()` (calls `device.destroy()`) → status goes `'lost'` then `'running'` within 2 s, and the smoke golden still passes after recovery.
- [ ] V5: `__heph.gpu.caps()` lists features and tier. `?tier=low` forces `low`.
- [ ] V6: `pnpm size` → `gpu/` adds ≤ 12 KB gz.

## Validation (built the right thing)
- [ ] VA1: Owner opens the playground on Chrome desktop, Safari 26 and one Android phone. Each shows the smoke scene and a tier that matches the device class.
- [ ] VA2: A lane agent in M06 creates a new compute pipeline using only the public `gpu/index.ts` surface and docs, with no edits to `gpu/`.

## Log
- 2026-12-16: Record created.
