# M09: Global illumination

**State:** In progress
**Goal:** Scale from sky and GTAO to screen-space GI and a high-tier software BVH. Validate each step against a reference and the [device matrix](../ACCEPTANCE.md).

## Relations
- Depends on: [M03](M03_RUST_CORE.md) (obvhs spike), [M07](M07_DEFERRED_SHADING.md), [M08](M08_SHADOWS.md) (world-space shadows)
- Enables: [M11](M11_WATER_ICE.md) (ice reuses the BVH)
- Sources: Tiny Glade note §7 (whole section), §13, §14. [obvhs](https://docs.rs/obvhs). Architecture §6 (GI, denoiser, SH rows)
- Skills: `gpu-gems` (`lighting-shadows.md`, `gpgpu.md`), `shader-craft` (`sdf-light-gi.md`)

## Delivery stages

1. Establish sky + GTAO and a repeatable reference scene. Measure contact detail separately from bounce light.
2. Add screen-space tracing with reprojection, disocclusion rejection and sky fallback. Measure error and cost before adding BVH traversal.
3. Validate BVH construction, reference mode and off-screen radiance. Compare hybrid rendering with stage 2 at equal resolution. Keep the low path independent of BVH downloads. Run the [world-space comparison](../research/2026-12-18_WORLD_GI.md) now, then use M15 for graduation.

### Stage 3 comparison gates

- [ ] Compare sky + GTAO, SSGI, direct world probes, radiance cascades and hybrid BVH from the same camera. Favor stable, soft Tiny Glade-style color transfer and legible silhouettes over small improvements in reference error. Retain V3 as a separate quantitative check.
- [ ] Pan past the window, reveal occluded walls, cut and return with TAA disabled. Check for visible rays, bright leaks, stale shading and changes in indirect light on fixed receivers. Repeat with TAA enabled.
- [ ] Measure p95 and worst frame during camera movement, sun changes and geometry edits separately. Charge cache refresh, upload, AO and extra deferred sampling. Verify pacing on physical low-tier hardware before changing presets.
- [ ] Review noon and sunset captures with the owner. Use M15 to compare against the production candidate, keeping M24 selective refinement independent.

## Requirements
Lanes: `gi` (R1–R12; owns `crates/heph/src/bvh/`), `test` (R13). Runs in parallel with [M10](M10_FOLIAGE.md) and [M13](M13_FOG_LOCAL_LIGHTS.md).

- [ ] R1 [gi]: Proxy geometry: low-poly proxies per mesh (authored or the lowest LOD), roofs included (§7, v1.16).
- [ ] R2 [gi]: BVH build in wasm: `obvhs` only after a WASM runtime retest fixes the M03 timer trap and measures a separate module or a minimal SAH binned BVH2 in Rust. Collapsed to CWBVH (80 B/node) or BVH4 if CWBVH decoding is too costly in WGSL (decide by benchmark, log it). Built in a worker (M03 jobs), refit on edits, full rebuild when refit quality drops. Refit policy is Hephaestos design: the Tiny Glade note §15 lists it as not found.
- [ ] R3 [gi]: Upload the BVH to a storage buffer. WGSL traversal in compute with a private-memory stack, u32 indices and bit operations, floating-point ray math.
- [ ] R4 [gi]: Ray generation at quarter resolution: 1 cosine-hemisphere ray per 4×4 block, blue-noise rotated per frame (§7).
- [ ] R5 [gi]: Tracing order: screen-space march first. On failure, BVH trace. Reproject visible hits into previous linear opaque lighting, validating depth and normals. For off-screen hits approximate diffuse radiance as emission + albedo/π × (sky irradiance + visibility × direct sun irradiance × max(0, N·L)). Query M08 world-space shadows within valid coverage, otherwise use a bounded proxy shadow ray or a documented sky-only fallback. Never sample screen visibility outside its domain.
- [ ] R6 [gi]: Encode radiance as L1 SH in 3 `rgba16float` textures. Spatial reconstruct of 8 quarter-res rays, then a full-res cross-bilateral resolve against normals (§7).
- [x] R7 [gi]: Denoiser (ReBLUR-style, 3 passes): new samples; reproject + gap-fill; tiny spatial blur fed back into history. Ping-pong textures, no read-while-write race (architecture §6). Blur radius shrinks as sample count grows.
- [x] R8 [gi]: GTAO at half res as the bilateral edge-stopping weight, plus ~0.2× AO multiplied back in for contact detail (§7).
- [x] R9 [gi]: Multi-bounce: rays read last frame's pre-fog opaque lighting with bounded feedback and invalidation on edits, so bounces accumulate over time (§7).
- [ ] R10 [gi]: Tiers: `high` full pipeline; `mid` screen-space with sky fallback, optionally compare sparse BVH misses at one ray per 32 pixels; `low` GTAO + sky ambient only. Switching tier does not leak history artefacts.
- [ ] R11 [gi]: Reference mode: a progressive path tracer (~3 bounces) over the same BVH, toggled through `__heph`, used to compare against (§7: "very important to have it on hand").
- [ ] R12 [gi]: Debug: view modes `gi`, `ao`, `gi-samples`, `bvh-heat` (traversal steps per pixel).
- [x] R13 [test]: Scene `gi-cornell-cottage.json`: one M07 cottage interior with a single window, sun through it, colored walls.

## Verification (built right)
- [ ] V1: `cargo test -p heph bvh` → traversal results equal brute-force ray/triangle on 10k random rays.
- [ ] V2: WGSL traversal matches the Rust traversal on the same ray set (compute readback test in `pnpm test:gpu`).
- [ ] V3: Reference comparison: `gi-cornell-cottage` after 256 converged frames vs. the reference mode after 4,096 samples → mean relative luminance error ≤ 5% (logged per release).
- [ ] V4: Edit test: delete a wall during play. GI settles within 30 frames with no "phantom shadow" left (§7 DDGI failure) in the capture diff.
- [ ] V5: `pnpm bench bricks-1m` (Desktop-mid budget, dev profile): GI total ≤ 1.5 ms; BVH refit for a 1k-brick edit ≤ 4 ms in a worker with no main-thread hitch over 1 ms.
- [ ] V6: Each tier renders its golden; `--caps=min` matches within tolerance.

- [ ] V7: Test a sun-occluded surface with nonzero sky, out-of-cascade hits and a bright fog or glass overlay. Verify sky survives shadowing and overlays never enter bounce history. Report each delivery stage independently.

## Validation (built the right thing)
- [ ] VA1: Owner compares interior bounce light in a cottage at noon and sunset to the reference mode and accepts it.
- [ ] VA2: The GI stays stable (no flashing in crevices, no metallic sheen, §7 screen-probe failures) during a 60 s fly-through.

## Log
- 2026-12-16: Record created.
- 2026-12-17, Sprint 3, gi/test, 1b81878 dirty. Stage 1, R13 and parts of R8/R10/R12. [Cottage interior](../../apps/playground/scenes/gi-cornell-cottage.json) uses the M07 floor and timber palette, red and green walls, two neutral blocks and a single east window at 08:15. Fixed fly camera, no random geometry. Compare [lit](../../tests/golden/gi-cornell-cottage.png) and [AO](../../tests/golden/gi-cornell-cottage.ao.png) after ten steps. Open `/?scene=gi-cornell-cottage`, use `&ao=0` for sky alone or `__heph.view('ao')` for visibility. Existing scenes opt in with `&ao=1`.
  - Half-resolution GTAO uses three slices with five samples per side over 0.55 world units. A depth/normal bilateral resolve supplies full-resolution visibility. Only hemisphere ambient takes the 20% contact term. No bounce, history or BVH. R8 stays open for using AO to guide GI reconstruction. M07 V2/V4 and M08 off-screen coverage R2/V6 remain open. M03's timer issue is deferred to stage 3.
  - `pnpm check` (65 Vitest, 8 Rust) and `pnpm size` pass. SwiftShader `pnpm test:gpu` and `--caps=min` match both new captures at 0.000% MAD. Both suites still fail on the nine existing M07 daylight comparisons pending lead review. Their references are unchanged. V6 remains open for tier coverage.
  - `pnpm test:lighting` passed. Low tier at 256², TAA off, one step then capture, mean absolute display RGB change 0.001254 on [0,1] versus AO off. At 301×173 all 52,073 pixels read back, visibility 0.075–1. HUD imports now finish before publishing the agent API so the first view change cannot race initial graph stats.
  - [Timing report](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/gi-cornell-cottage.json) from `pnpm bench gi-cornell-cottage --tier=low`. Windows, headless Chromium 156, RTX 4070 Laptop, full caps, developer timestamps, 1920×1080 at scale 1, geometry, shadows, AO, deferred, debug and TAA/display. Three isolated runs of 120 warmup + 300 measured frames. Paired GTAO + resolve p95 0.225/0.220/0.243 ms, whole GPU frame p95 0.963/0.910/0.933 ms. Ungated dev profile. V5 and owner VA remain open. Next compare screen-space bounce against this baseline before BVH work.

- 2026-12-17, Sprint 3, gi/test, 1b81878 dirty. Stage 2 prototype. R7–R9 implemented. R4 uses a small periodic rank tile and frame rotation. Blue-noise quality remains unverified. R5 covers screen hits only. R6 evaluates the three L1 textures during an eight-ray half-resolution gather, then resolves diffuse RGB at full resolution against normals, depth and GTAO. Full-resolution SH evaluation remains open. R10 uses the same screen-space path on mid and high until stage 3. Low omits the bounce passes and histories. R12 adds `gi` and `gi-samples` to `ao`. Sample age saturates at 32.
  - The revised fixture b9b100c38ce7 replaces the stage 1 images. It has a neutral sphere, angled blocks, timber trim, an 08:00 key and scene-specific exposure. Use [sky + GTAO](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/cottage-off.png), [screen-space GI](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/cottage-on.png) and [indirect light](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/cottage-gi.png) for the same camera and light, mid tier, 960×600, 96 paused frames then capture. Open `/?scene=gi-cornell-cottage&tier=mid&gi=1`. Set `gi=0` for the baseline, and also `ao=0` for sky only. No random geometry. Shading replaces hemisphere ambient with the estimate, using sky for misses. Eligible hits read previous pre-overlay linear HDR with 0.94 feedback and a peak channel cap of 4. Edits invalidate all bounce history, so continuous scene changes can suppress accumulation.
  - [GI check](../../tests/gpu/gi.mjs) on SwiftShader with full and minimum caps, 301×173, TAA off. After 48 frames, swapping the red wall for green shifted the neutral back-wall patch by 4.35 red and 4.14 green display levels out of 255 in the expected directions. V4 partial. Reloading without that wall after either color yielded zero residual at frame 30. A camera reversal, edit and tier rebuild each dropped the age view from 255 to 49. Individual deletion under BVH refit remains open. V6 partial. All five cottage goldens match at 0.000% MAD in both modes, including [mid](../../tests/golden/gi-cornell-cottage.mid.png) and [high](../../tests/golden/gi-cornell-cottage.high.png) at 32 renders plus capture. `pnpm check` (66 Vitest, 8 Rust), size and lighting pass.
  - Ungated performance. Windows, Chromium 156, RTX 4070 Laptop, full caps, 1080p scale 1, mid tier, timestamps with developer features, 3 runs × 120 warmup + 300 measured frames. [Initial run](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/gi-cornell-cottage-deferred.json) with `--deferred` reached 8.143 ms worst p95 for summed GI passes and lighting history. Repeated `pnpm bench gi-cornell-cottage --tier=mid` with [--gi=0](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/gi-cornell-cottage-gi0.json) and [--gi=1](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/gi-cornell-cottage-gi1.json). Whole GPU frame p95 12.615/11.720/12.086 ms off and 17.255/18.005/18.402 ms on. GI including AO and history reached 9.269 ms worst p95. M08 receiver masking is disabled with GI. Baseline timing also varied substantially. These runs exceed the provisional 1.5 ms goal and do not certify V5 on bricks-1m.
  - Open work includes profiling the full-resolution passes, camera motion stability, off-screen visibility, the M03 BVH retest and reference-mode error. No BVH or reference tracer yet. V3, V7 and both owner checks remain open.

- 2026-12-17, M07/M09 follow-up, 1b81878 dirty. [Moving detail and GI noise](../research/2026-12-17_TEMPORAL_STABILITY.md#follow-up--moving-detail-and-gi-noise). Recurrent filtering, stratified rays and packed surface history reduced wall noise. Mid GI including AO p95 reached 2.344 ms against the provisional 1.5 ms. Windows, Chromium 156, RTX 4070 Laptop, developer timestamps, full caps, 120 warmup + 300 frames × 3, then live clock at fixed camera. History output now costs time inside lighting.deferred. V5 remains open. The baseline had large unrelated timing spikes. Avoid attributing the entire difference to this revision. Low keeps sky and GTAO. No discrete low-power adapter or phone measured.
  - Updated only mid, high and indirect cottage goldens after reviewing the new filter. The first comparison changed 0.345% of lit pixels and 1.166% of indirect pixels beyond tolerance. Five cottage cases and GI transfer, cut and deletion checks passed under full and minimum caps. Wall deletion residual 0 after 30 frames. pnpm check, size, test:lighting, test:temporal and test:reconstruction passed. Stage 3 off-screen transport remains open.
- 2026-12-18. [World probes and two-level radiance cascades](../research/2026-12-18_WORLD_GI.md) run in the WebGPU cottage. Mid and low preset checks passed for camera return, wall recolor, removal and dusk. The final analytic mid flight averaged 119.51 fps at 1080p on an RTX 4070 Laptop with six intervals over 17 ms. VA2 needs visual review and V5 remains open. Keep the two modes opt-in.
- 2026-12-18. [Engine-wide world sampling](../research/2026-12-18_WORLD_GI.md#engine-integration) replaces the 128-object cottage trial. GPU fit, occupancy, triangle shells for selected large shapes, near and far visibility checks, tiered daylight updates and fixed cache retention now run in the deferred renderer. The low preset passed five minimum-cap scene checks, including a rotated hierarchy and empty-scene recovery. Both sealed-wall receiver checks showed zero color transfer. The million-brick replay ran with reduced resolution. Mid frame pacing, the software BVH, M09 V3/V5, large-edit pacing, device matrix and visual acceptance remain open.
