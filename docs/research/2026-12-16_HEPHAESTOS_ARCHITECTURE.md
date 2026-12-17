# Hephaestos engine architecture

**Date:** 2026-12-16
**Revised 2026-12-17.** Working contracts and proposed extensions. [Roadmap](../ROADMAP.md) owns direction. [Acceptance](../ACCEPTANCE.md) owns provisional targets. Check milestone logs for implementation status.

## Description
The foundation decisions for Hephaestos, a lightweight WebGPU + TypeScript + Rust engine for web experiments, games and experiences. It also maps each [Tiny Glade technique](2026-12-16_TINY_GLADE_RENDERER.md) to WebGPU.

## Problem
How can a small web application opt into advanced rendering and simulation while keeping the result inspectable, reproducible and affordable?

## Research

### 1. Platform contract

Use the [WebGPU specification](https://www.w3.org/TR/webgpu/), [WGSL specification](https://www.w3.org/TR/WGSL/) and per-device `pnpm caps` evidence. Browser version alone cannot certify support. Handle absent adapters and failed device requests. Test minimum capabilities and real devices. Query optional features, limits and language extensions independently. Keep portable workgroup and u32 paths. The table in §6 describes design assumptions to recheck at implementation time.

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
- **D12. Port selectively.** Compare native capability, portable approximation, lower quality and omission. Price synchronization, memory, bandwidth and maintenance. Document unsupported combinations. Keep optional features behind capability checks.
- **D13. Pay for imports.** M15 and M25 must isolate optional WGSL, workers, assets and WASM as well as JS. The current [shader glob](../../packages/engine/src/gpu/shader.ts) eagerly includes non-debug WGSL. Narrow it before adding experiment shaders. Use feature-local registration and prove absence in a consumer build.
- **D14. Keep state near its consumer.** GPU simulations stay resident. Worker jobs exchange bulk buffers. Assign one authoritative writer for each transform or field. Read back only bounded results for gameplay or diagnostics. Include synchronization cost in comparisons.
- **D15. Host lifecycle.** M24 owns invalidation, idle, visibility and teardown. A static view can stop once temporal work converges. Continuous simulation must explicitly request updates. Preserve ordinary page content when initialization fails.
- **D16. One observable interface.** Bind UI and agent controls to the same actions, units, ranges and defaults. Expose active tier, fallbacks and graph state in development. Keep production independent of debug code.

### 3. Conventions (frozen in M01)
- Right-handed, Y-up, meters. Column-major matrices.
- Reverse-Z with an infinite far plane: `depth32float`, clear 0, compare `greater`.
- HDR in `rgba16float`, linear. Output to `getPreferredCanvasFormat()`, with sRGB encoded in the final pass or through an `-srgb` view format.
- Bind groups: 0 frame (camera, time, globals), 1 pass, 2 material, 3 draw.
- Every GPU object gets a `label` equal to `pass/resource`.
- Fixed simulation step of 1/120 s. Render interpolates. The RNG is seeded per scene.
- Development uses COOP/COEP for isolation. Treat clock precision as measured. No required shared memory. M24 verifies ordinary non-isolated hosting.

### 3b. Frame order and data lifetime

The app composes passes with `engine.use([...])`. This table is the target dependency order, including future slots. The current [geometry implementation](../../packages/engine/src/render/geometry/culling.ts) uses previous visibility and current depth. A small app may omit the entire deferred chain when its passes supply their own inputs.

| Slot | Reads | Produces | Record |
|---|---|---|---|
| simulation | fixed tick, inputs, prior state | fields, poses and particle buffers | M21–M23 |
| geometry prepass | previous visible IDs, current transforms | cleared G-buffer and reverse-Z depth | M06 |
| geometry HZB | current prepass depth | current min-depth pyramid | M06 |
| geometry late | HZB and all candidates | completed G-buffer, depth, next visibility | M06, M10 |
| shadows | depth, normals and casters | cascades, transforms, coverage and screen visibility | M08 |
| gi | G-buffer, shadows, previous opaque lighting | AO and indirect radiance | M09 |
| atmosphere | lights, depth, world-space shadows | light lists and integrated froxels | M13 |
| lighting | G-buffer, visibility, indirect, light lists | linear HDR, optional lighting history for next frame | M07, M09 |
| fog | HDR, depth and froxels | fogged HDR | M13 |
| forward | optional opaque snapshot, depth, froxels | water, ice and transmission composited into HDR | M11, M16 |
| post | HDR and depth | defocused HDR | M12 |
| aa | HDR, velocity and previous AA history | output-size HDR and next AA history | M07 |
| debug and display | resolved HDR and depth | overlays then AgX and sRGB canvas | M05, M07 |

- Define neutral inputs or remove consumers when a producer is absent. A graph toggle must never read uninitialized data. M15 comparisons isolate both downstream resources and histories.
- Use separate previous and next history resources. Reproject lighting using previous camera and object motion, reject mismatched depth or normals. Reset on camera cuts, incompatible size or tier changes, device restore and topology changes. Invalidate affected regions after edits or clear conservatively.
- Keep pre-fog, pre-exposure opaque lighting separate from `hdr.opaque`, the optional post-fog copy for refraction. Give the copy one shared producer even when M16 is absent. Partial overlay draws load existing color. Fullscreen sampled read/modify/write uses distinct versions as in [compile.ts](../../packages/engine/src/graph/compile.ts). Never sample the same subresource used as a writable attachment in the same pass.
- Specify simulation substeps and overrun policy separately from render cadence. Key histories by view and variant. Reprice all additional views and previews.

### 4. Directory layout (frozen in M01)
```
apps/playground/             Vite app: scenes/*.json, debug UI (components/atoms|molecules|organisms)
packages/engine/src/core/    status, clock, loop, input
packages/engine/src/gpu/     device, caps, tiers, resources, shaders, pipelines
packages/engine/src/graph/   frame graph, transient pool, profiler
packages/engine/src/scene/   TS SoA scene store, handles, undo (D3)
packages/engine/src/render/  geometry/ shading/ shadows/ gi/ foliage/ water/ post/ fog/
packages/engine/src/debug/   cameras, grid, draw, gizmos, wireframe, overlay, agent API
packages/engine/src/wasm/    loader, layout.gen.ts
packages/engine/src/utils/   pure helpers (math, hash, pack)
packages/engine/shaders/     *.wgsl, mirroring render/; shared/ for includes
crates/heph/src/             lib.rs (exports), mem, layout, math, procgen/, bvh/
schema/layouts.json          shared struct schema (D4)
packages/engine/src/lab/     experiment registry, A/B views, metrics, inspector (M15)
packages/engine/src/experiments/<name>/   one folder per experiment; shaders in shaders/experiments/<name>/
tools/                       serve, gen-layouts, golden, bench, size, lab; neural/ (Python training bridge, M19)
tests/gpu/, tests/golden/    headless GPU specs and reference PNGs
```

### 5. Frame budget

[Acceptance](../ACCEPTANCE.md) defines the device matrix and measurement protocol. These are provisional Desktop-mid allocations at 1080p. Measure the complete frame independently. Simulation, uploads and extra passes need explicit room within the preset.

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

- The 7 ms envelope includes the debug allowance. Reallocate it explicitly for production. The M06 V4 log shows that these allocations still need proof.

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
| Contact shadows, "dual sampler" (§5) | Depth textures cannot be linearly filtered without compare | `textureGather` on depth: the maximum is nearest, minimum is farthest under reverse-Z. One fetch |
| Screen-space-first GI + CWBVH fallback (§7) | Core compute. Stack in private memory. No 64-bit needed | M03 found a runtime timer trap. Require a verified fix or portable BVH2, then upload to storage |
| Denoiser reads its own output (§7 race) | A texture cannot be sampled and storage-written in one dispatch; verify format and access support | Ping-pong two textures. No race |
| L1 SH radiance (§7) | Core | 3 × `rgba16float`. On Low tier: AO-only + sky |
| GTAO edge-stopping (§7) | Core | Same |
| Water SSR + miss compaction (§8) | `dispatchWorkgroupsIndirect` core | Same; off-screen miss → black |
| Ice rough reflection (§8) | Core | Same, reusing the GI BVH |
| DoF 1D slices, LDS bitmasks (§9) | Workgroup memory, `firstLeadingBit`, u32 bitmasks: core | Same; tile classification by CoC |
| TAA / TGSR (§10) | Core | TAAU with dynamic resolution. No neural net |
| Froxel fog (§11b) | 3D `rgba16float` storage textures core | Same |
| Wireframe (debug) | No line polygon mode; in indexed draws `vertex_index` is the index value | Non-indexed draw pulling indices from a storage-bound index buffer, barycentric from `vertex_index % 3`, `fwidth` AA |
| GPU timings | `timestamp-query` optional | Queue completion is an elapsed-time diagnostic only |
| Subgroup scans/reductions | `subgroups` optional | Workgroup-memory fallback is mandatory |
| Visibility buffer (not used in §3) | No 64-bit atomics | Thin G-buffer, as Tiny Glade |

### 7. Agent-friendliness, two meanings
- **Codebase:** small files (≤ 300 lines), one concept per file, one public `index.ts` per folder, generated layouts (D4), each check one headless command, lane-owned folders (ROADMAP swarm protocol).
- **Runtime:** deterministic stepping, scene-as-JSON, and a dev-only `globalThis.__heph` API (state dump, frame-graph dump, pass toggles, texture capture to PNG, camera set, `step(n)`). Agents verify renders through it instead of eyeballing them.

## Decision history

- 2026-12-16 · Established TS GPU ownership, Rust jobs, generated layouts and explicit frame graph.
- 2026-12-17 · Adopted core, renderer and laboratory tracks. Corrected reverse-Z terminology and geometry order. Separated lighting history, world-space shadows and forward snapshots. Made portability a measured trade-off. See [research atlas](README.md) and [workflow](../WORKFLOW.md) for extending these contracts.
