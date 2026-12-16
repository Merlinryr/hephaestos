# Hephaestos engine architecture

**Date:** 2026-12-16
**Status:** Open until the owner confirms assumptions A1–A3 in [ROADMAP](../ROADMAP.md)

## Description
The foundation decisions for Hephaestos, a lightweight WebGPU + TypeScript + Rust engine for web experiments, games and experiences. It also maps each [Tiny Glade technique](2026-12-16_TINY_GLADE_RENDERER.md) to WebGPU.

## Problem
Which core architecture lets agent swarms build a Tiny-Glade-class renderer at 120 fps on desktop and 60 fps on mobile in the browser, without rewrites?

## Research

### 1. Platform facts (from web searches on 2026-12-16; newest sources are from Jan 2026, spec pages not re-read. M02 R12 `pnpm caps` verifies them per device)
- WebGPU ships in Chrome/Edge (desktop since 113, Android 12+ since 121 on Qualcomm/ARM GPUs), Safari 26 (macOS, iOS, iPadOS, visionOS) and Firefox (141 on Windows, 145 on Apple-silicon macOS). Firefox on Linux, Intel Macs and Android is not confirmed stable. [web.dev](https://web.dev/blog/webgpu-supported-major-browsers)
- Multi-draw indirect exists only as `chromium-experimental-multi-draw-indirect`, behind the "Unsafe WebGPU" flag. It is not portable. [Chrome 131](https://developer.chrome.com/blog/new-in-webgpu-131)
- `subgroups` is an optional feature. Chrome added `subgroup_id` in Jan 2026. Detect WGSL extensions with `navigator.gpu.wgslLanguageFeatures`. [Chrome 144](https://developer.chrome.com/blog/new-in-webgpu-144), [Chrome 145](https://developer.chrome.com/blog/new-in-webgpu-145)
- `timestamp-query`, `indirect-first-instance`, `shader-f16` and `float32-filterable` are optional in the [WebGPU spec](https://www.w3.org/TR/webgpu/#feature-index). Every one needs a fallback path.
- WGSL has no 64-bit integers and no 64-bit atomics. [WGSL spec](https://www.w3.org/TR/WGSL/)
- No size figure for wgpu-in-wasm was found. For comparison, luma.gl's WebGPU backend is ~57 KB gzip on top of its core. [luma.gl](https://luma.gl/next/docs/developer-guide/bundling)

### 2. Decisions
- **D1: TypeScript owns the GPU and the scene. Rust is a job library.** Every WebGPU call and all scene data live in TS. Rust compiles to wasm with raw `extern "C"` exports (no wasm-bindgen, no wgpu) and runs heavy CPU jobs in workers: BVH builds, cluster LOD, mesh processing, procedural generation. Why: GPU calls skip the wasm→JS glue, gameplay code stays in one language, and Rust is used only where it is measurably faster.
- **D2: WebGPU only.** No WebGL2 fallback, because the Tiny Glade techniques are compute-first (§3–§9 of the note). Unsupported browsers get one clear message.
- **D3: Scene data lives in TS typed arrays as SoA tables.** Layouts come from `layout.gen.ts`; uploads use `queue.writeBuffer` straight from the arrays over dirty ranges. Rust jobs take an `ArrayBuffer` and return one, by transfer. No views into wasm memory on the main thread.
- **D4: One schema, three languages.** `schema/layouts.json` is the single source for every struct shared by Rust, TS and WGSL. `tools/gen-layouts.mjs` generates `crates/heph/src/layout.rs`, `packages/engine/src/wasm/layout.gen.ts` and `packages/engine/shaders/shared/layout.wgsl`. Nobody edits generated files.
- **D5: No ECS in core.** SoA tables plus generational `u32` handles, like Tiny Glade keeping only a minimal `bevy_ecs`. A game-level ECS is added only when a game needs one.
- **D6: An explicit frame graph, compiled on config change, not every frame.** Each pass declares the named resources it reads and writes. Transient textures are pooled. There is one command encoder per frame. Static passes use render bundles.
- **D7: WGSL plus a tiny preprocessor.** It supports `#include` and `#if FEATURE`, with defines from device capabilities. No TSL, and no naga in the browser.
- **D8: Explicit state.** Engine status is one value, `'booting' | 'running' | 'paused' | 'lost' | 'error'`. Pass and tier status work the same way. No boolean combinations.
- **D9: Display transform is AgX, analytic, with no LUT asset.** Tony McMapface (note §10) is a later option behind the same interface.
- **D10: Tooling.** pnpm workspace, Vite (driven by `tools/serve.mjs` so `.claude/launch.json` stays valid), Vitest, Playwright plus headless Chromium for GPU tests, `@antfu/eslint-config`, Rust stable `wasm32-unknown-unknown` + `wasm-opt`.
- **D11: Experiments are first-class.** A technique starts as a lab experiment in its own folder behind a frame-order slot (§3b), with A/B views, reference metrics and a perf report ([M15](../milestones/M15_EXPERIMENT_LAB.md)). It moves into `render/` only after it wins. This is the main reason for a custom engine over Three.js: full control of passes, memory and WGSL.
- **D12: Build what WebGPU lacks, from the literature.** A missing feature (multi-draw count, 64-bit atomics, mesh shaders, filterable float32, subgroup matrices…) is not a reason to drop a technique. Emulate it in compute from published work (papers, GDC/SIGGRAPH/GPC talks), cite the source in a research note, measure it in the lab, and prefer the native feature when `Caps` reports it. §6 lists the first such replacements.

### 3. Conventions (frozen in M01)
- Right-handed, Y-up, meters. Column-major matrices.
- Reverse-Z with an infinite far plane: `depth32float`, clear 0, compare `greater`.
- HDR in `rgba16float`, linear. Output to `getPreferredCanvasFormat()`, with sRGB encoded in the final pass or through an `-srgb` view format.
- Bind groups: 0 frame (camera, time, globals), 1 pass, 2 material, 3 draw.
- Every GPU object gets a `label` equal to `pass/resource`.
- Fixed simulation step of 1/120 s. Render interpolates. The RNG is seeded per scene.
- COOP/COEP headers on: cross-origin isolation gives 5 µs `performance.now()` for the profiler. Nothing requires SharedArrayBuffer.

### 3b. Frame order (frozen in M01; the app composes the pass list)
The app calls `engine.use([...])` with passes in this order and may leave any out. Passes that read-modify-write the same resource (`hdr`) run in list order. Experiment slots (M15): `geometry` (1–2), `shadows` (3), `gi` (4), `lighting` (6), `forward` (8), `post` (9), `aa` (10).

| # | Pass | Reads | Writes | Milestone |
|---|---|---|---|---|
| 1 | cull + HZB | instances, `hzb` (prev) | visible lists, indirect args, `hzb` | M06 |
| 2 | geometry (bricks, foliage) | indirect args | `gbuffer.*`, `depth` | M06, M10 |
| 3 | shadows (SDSM, maps, TAA, contact) | `depth`, `gbuffer.normal` | `sun.visibility` | M08 |
| 4 | GTAO + GI | `depth`, `gbuffer.*`, `hdr` (prev), `sun.visibility` | `ao`, `gi.sh` | M09 |
| 5 | light clusters + froxels | `depth`, lights | `clusters`, `froxels` | M13 |
| 6 | deferred lighting + sky | `gbuffer.*`, `sun.visibility`, `ao`, `gi.sh`, `clusters` | `hdr` | M07 |
| 7 | fog apply | `froxels`, `depth` | `hdr` | M13 |
| 8 | forward: water / ice, transmission (slot `forward`) | `hdr`, `hdr.opaque`, `depth`, `froxels` | `hdr` | M11, M16 |
| 9 | DoF | `hdr`, `depth` | `hdr` | M12 |
| 10 | TAA / TAAU | `hdr`, `gbuffer.velocity`, `taa.history` | `hdr.out`, `taa.history` | M07 |
| 11 | debug overlays | `hdr.out`, `depth` | `hdr.out` | M05 |
| 12 | display (AgX + sRGB) | `hdr.out` | canvas | M07 |

### 4. Directory layout (frozen in M01)
```
apps/playground/             Vite app: scenes/*.json, debug UI (components/atoms|molecules|organisms)
packages/engine/src/core/    status, clock, loop, input
packages/engine/src/gpu/     device, caps, tiers, resources, shaders, pipelines
packages/engine/src/graph/   frame graph, transient pool, profiler
packages/engine/src/scene/   views over the wasm scene store, handles
packages/engine/src/render/  geometry/ shading/ shadows/ gi/ foliage/ water/ post/ fog/
packages/engine/src/debug/   cameras, grid, draw, gizmos, wireframe, overlay, agent API
packages/engine/src/wasm/    loader, layout.gen.ts
packages/engine/src/utils/   pure helpers (math, hash, pack)
packages/engine/shaders/     *.wgsl, mirroring render/; shared/ for includes
crates/heph/src/             lib.rs (exports), mem, scene, math, procgen/, bvh/
schema/layouts.json          shared struct schema (D4)
packages/engine/src/lab/     experiment registry, A/B views, metrics, inspector (M15)
packages/engine/src/experiments/<name>/   one folder per experiment; shaders in shaders/experiments/<name>/
tools/                       serve, gen-layouts, golden, bench, size, lab; neural/ (Python training bridge, M19)
tests/gpu/, tests/golden/    headless GPU specs and reference PNGs
```

### 5. Frame budget: 120 fps = 8.33 ms
- Desktop: GPU ≤ 7.0 ms, main-thread CPU ≤ 4.0 ms (JS + submit). Mobile: 60 fps, GPU ≤ 14 ms, CPU ≤ 6 ms. Both are measured on the reference devices in [ROADMAP](../ROADMAP.md) A3.
- Dynamic resolution holds the budget. Render scale drops to 0.5 before features switch off.
- Starting per-pass GPU budget on the Desktop-mid tier at 1080p output, to be tuned in M14:

| Pass | ms |
|---|---|
| Culling + HZB | 0.3 |
| G-buffer (bricks + foliage) | 1.4 |
| Shadows (map + TAA + contact) | 1.0 |
| Deferred lighting + sky | 0.5 |
| GI (trace + denoise + resolve) | 1.5 |
| Water / ice | 0.6 |
| DoF | 0.8 |
| Fog (froxels) | 0.3 |
| TAA / TAAU + AgX | 0.4 |
| Debug overlay (dev only) | 0.2 |
| **Total** | **7.0** |

- Tiny Glade itself runs 60 fps on a GTX 1060 and 30 fps on the Deck (note §11). So 120 fps on desktop assumes tiers and dynamic resolution; mobile runs the `low` tier at 60 fps.

### 6. Tiny Glade → WebGPU mapping
| Technique (note §) | WebGPU status | Hephaestos approach |
|---|---|---|
| GPU-driven instancing, 1 indirect draw per material (§3) | No indirect draw count; multi-draw only behind a Chrome flag | One `drawIndexedIndirect` per (material, mesh). Compute writes `instanceCount`; 0 is a cheap no-op. Draw count is fixed on the CPU, as in §3 |
| `firstInstance` in indirect args | Optional `indirect-first-instance` | Fallback: per-draw instance base in a dynamic-offset uniform (group 3) |
| Two-pass HZB culling (§3) | Core. Depth readable in compute; `r32float` storage | Mip-chain compute pass, min-reduction (reverse-Z farthest = smallest). Last frame's visible set is keyed by stable instance id |
| Analytic far-LOD box (§3) | `@builtin(frag_depth)` core; costs early-Z | Same; limited to the far LOD band |
| Foliage counting sort, 1,024 buckets (§4) | Core u32 atomics; 4 KB of workgroup memory fits the 16 KB default | Same. Cap chunk-draw count; beware command-processor spam (§13) |
| PCF + PCSS, normal offset (§5) | Comparison samplers core | Same |
| Shadow TAA with variance clip (§5) | Core | Same |
| SDSM + receiver mask (§11b) | Core compute min/max reduction (atomicMin on float bits) | Same |
| Contact shadows, "dual sampler" (§5) | Depth textures cannot be linearly filtered without compare | `textureGather` on depth: the max of 4 = "furthest", the min = "closest". One fetch |
| Screen-space-first GI + CWBVH fallback (§7) | Core compute. Stack in private memory. No 64-bit needed | BVH built in wasm (spike: `obvhs` on `wasm32`), uploaded as a storage buffer |
| Denoiser reads its own output (§7 race) | A texture cannot be sampled and storage-written in one dispatch; read-write storage only for r32* formats | Ping-pong two textures. No race |
| L1 SH radiance (§7) | Core | 3 × `rgba16float`. On Low tier: AO-only + sky |
| GTAO edge-stopping (§7) | Core | Same |
| Water SSR + miss compaction (§8) | `dispatchWorkgroupsIndirect` core | Same; off-screen miss → black |
| Ice rough reflection (§8) | Core | Same, reusing the GI BVH |
| DoF 1D slices, LDS bitmasks (§9) | Workgroup memory, `firstLeadingBit`, u32 bitmasks: core | Same; tile classification by CoC |
| TAA / TGSR (§10) | Core | TAAU with dynamic resolution. No neural net |
| Froxel fog (§11b) | 3D `rgba16float` storage textures core | Same |
| Wireframe (debug) | No line polygon mode; in indexed draws `vertex_index` is the index value | Non-indexed draw pulling indices from a storage-bound index buffer, barycentric from `vertex_index % 3`, `fwidth` AA |
| GPU timings | `timestamp-query` optional | Fallback: whole-frame time via `onSubmittedWorkDone` |
| Subgroup scans/reductions | `subgroups` optional | Workgroup-memory fallback is mandatory |
| Visibility buffer (not used in §3) | No 64-bit atomics | Thin G-buffer, as Tiny Glade |

### 7. Agent-friendliness, two meanings
- **Codebase:** small files (≤ 300 lines), one concept per file, one public `index.ts` per folder, generated layouts (D4), each check one headless command, lane-owned folders (ROADMAP swarm protocol).
- **Runtime:** deterministic stepping, scene-as-JSON, and a dev-only `globalThis.__heph` API (state dump, frame-graph dump, pass toggles, texture capture to PNG, camera set, `step(n)`). Agents verify renders through it instead of eyeballing them.

## Conclusion
- TS-owned WebGPU, a raw-ABI Rust wasm data core, a schema-generated struct layout, an explicit frame graph and a debug/agent API form the foundation. Every Tiny Glade technique maps to core WebGPU with known fallbacks.
- Work is split into [M01](../milestones/M01_FOUNDATIONS.md)–[M14](../milestones/M14_DEVICE_MATRIX.md) (production renderer) and [M15](../milestones/M15_EXPERIMENT_LAB.md)–[M19](../milestones/M19_NEURAL_RENDERING.md) (lab and experiments) in [ROADMAP](../ROADMAP.md).
