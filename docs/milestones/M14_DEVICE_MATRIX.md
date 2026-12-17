# M14: Device matrix and performance gate

**State:** In progress
**Goal:** Make performance evidence available from the first render loop through release. [Acceptance](../ACCEPTANCE.md) defines budgets, measurements and quality rules.

## Relations
- Depends on: [M04](M04_FRAME_GRAPH.md) for M14a. M14b runs incrementally. M14c adds [M05](M05_DEBUG_TOOLKIT.md), [M06](M06_GPU_DRIVEN_GEOMETRY.md), [M07](M07_DEFERRED_SHADING.md), [M08](M08_SHADOWS.md), [M09](M09_GLOBAL_ILLUMINATION.md), [M10](M10_FOLIAGE.md), [M11](M11_WATER_ICE.md), [M12](M12_DEPTH_OF_FIELD.md), [M13](M13_FOG_LOCAL_LIGHTS.md), [M24](M24_WEB_INTEGRATION.md), [M25](M25_ASSET_RESIDENCY.md) and any graduated features in the release preset.
- Enables: recurring regression checks and release certification.

## Requirements

### M14a · Start now
- [ ] R1 [lead]: Confirm A3 hardware, browser, quality, output and power mode. Record owner decisions. Align profiles, tier defaults and controller targets. Explicitly label unconfirmed and ungated runs.
- [ ] R2 [test]: Extend the benchmark to support isolated and moving throughput runs, separate cold start, raw frame samples, per-pass and whole-frame median/p95, CPU, timing source, render scale, caps and preset. Preserve reports by build and device.
- [x] R3 [test]: Implement `pnpm bench all --gate`. Fail on missing evidence, unsupported required metrics, profile mismatch, over-budget pass or frame, or quality below the agreed floor. Never certify a different adapter through a scalar factor.

### M14b · Repeat on integration
- [ ] R4 [gpu]: Maintain minimal device-specific workarounds with reproducer, affected configurations, test and removal condition. Check fallback paths, timer precision and constrained memory.
- [ ] R5 [test]: Run a 30-minute path with seeded edits. At matching scene state after warmup require ≤5% growth in tracked live bytes, no unexpected device loss and pacing within acceptance. Archive long frames and thermal trends.

### M14c · Release
- [ ] R6 [lead]: Audit actual shipped entries, optional payloads, GPU peaks and all supported presets. Freeze a report for each named reference configuration. Distinguish full scenes from pass microbenchmarks.

## Verification (built right)
- [x] V1: M14a fixtures demonstrate pass, over-budget, missing query, null factor and wrong-device outcomes. Check percentile calculations against known samples.
- [ ] V2: M14c reports demonstrate independent CPU, GPU, throughput, visual and presentation results on every confirmed profile. A missing measurement remains open.
- [ ] V3: M14b runs default and minimum-capability goldens per preset, and documents intentionally different algorithms against their own references.
- [ ] V4: M14b soak passes on a desktop and a phone. M14c links the retained reports.

## Validation (built the right thing)
- [ ] VA1: Owner builds a tiny diorama toy (place walls, lanterns, a pond) on top of the public API in one sitting and judges the foundation effortless to build on.
- [ ] VA2: Owner plays it on a phone and a desktop and finds both smooth.

## Log
- 2026-12-16: Record created.
- 2026-12-17, M14a R2/R3/V1, test lane, 50c010a dirty (uncommitted docs plus in-progress M06 geometry edits in the same checkout). Scenes graph-basic, debug-lines, bricks-1m, bricks-occlusion; fixed scene camera, isolated 3 runs × (120 warmup + 300 frames) in alternating order, plus one moving run (loop, clock and DRS live). RTX 40 laptop (`chromium-nvidia-lovelace`), headless Chromium 156, `--enable-webgpu-developer-features`, timestamp queries, tier pinned high, 1920×1080, DPR 1, scale 1. `pnpm bench all --moving --gate`: worst-run frame p95 GPU / CPU: graph-basic 0.112 / 0.280 ms, debug-lines 0.336 / 1.965 ms, bricks-1m 3.784 / 0.455 ms (prepass p95 2.664, hzb 0.347, late 0.806), bricks-occlusion 1.033 / 0.485 ms. Tracked live GPU bytes 23.8, 27.8, 224.7 (peak 232.7), 84.7 MiB; graph pool 23.7–64.7 MiB; canvas, browser and driver memory unknown. Moving run 119.7–119.8 fps (rAF-paced headless), scale 1. Every scene **ungated** (dev: null factor, profile unconfirmed, no pass allocations, no quality floor), so `--gate` exits 1. Reports in `bench/reports/<device>/<commit>[-dirty]/` (local, not yet retained). `tools/gate.test.mjs` (11 Vitest cases) checks nearest-rank percentiles against known samples and pass, over-budget pass and frame, missing query, no timestamps, null and scalar factor, wrong adapter and output, quality floor and unconfirmed outcomes. Gating this report as desktop-mid fails on device (lovelace is not a desktop-mid adapter) and on hzb and `geometry.` p95, as expected. R2 stays open: the moving run has no camera path and no per-frame CPU samples (the render loop does not expose them), and raw per-pass GPU samples come from wrapping profiler readbacks by label rather than an engine API. R1 stays open: `bench/profiles.json` now mirrors the provisional ACCEPTANCE matrix with every profile `unconfirmed`, pending owner decisions.
- 2026-12-17, M14a R1, lead. Owner questions still open: (1) hardware and browser per profile, and whether `intel/gen-12lp` and `amd/rdna-3` are the right laptop-igpu adapter names; (2) whether the RTX 40 laptop (`lovelace`) is a reference for any profile or trend-only; (3) quality floor per profile, and whether the bench pins `high` or the profile tier; (4) approval of the provisional fps, CPU/GPU p95 values and desktop-mid pass budgets (`geometry.` 1.7 ms, `debug.` 0.2 ms); (5) power mode and DPR for apple and phone; (6) whether the DRS target follows each profile's fps instead of the hardcoded 120 Hz in the engine and `tools/drs.mjs`; (7) commit `bench/reports/` or ignore it and keep a compact summary. Cross-lane follow-ups for R2: graph profiler logs per-frame `{cpu, frame, ...passMs}` with `take()`, `graph.samples()` and `__heph.samples()` expose it, then `tools/bench.mjs` drops its readback wrappers; 3D texture mips are overcounted as layers; `scene.bench.ts` (core) still scales budgets by `factor` and must report ungated instead. `tools/serve.mjs` disables HMR for the test server so concurrent edits no longer reload bench and golden pages.
- 2026-12-17, Sprint 1 integration, lead, 50c010a + uncommitted M03/M06/M14a changes. `pnpm check` (58 Vitest, 7 cargo), `pnpm test:gpu` and `--caps=min` (all goldens mad 0.000%), `pnpm test:geo`, `pnpm size` (core 32.18, gpu 11.31, debug 18.37, wasm 9.99 KB gz) and `node tools/check-docs.mjs` pass. Benchmarks not rerun on the integrated tree.
