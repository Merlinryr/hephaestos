# M14: Device matrix and performance gate

**State:** Planned
**Goal:** Make performance evidence available from the first render loop through release. [Acceptance](../ACCEPTANCE.md) defines budgets, measurements and quality rules.

## Relations
- Depends on: [M04](M04_FRAME_GRAPH.md) for M14a. M14b runs incrementally. M14c adds [M05](M05_DEBUG_TOOLKIT.md), [M06](M06_GPU_DRIVEN_GEOMETRY.md), [M07](M07_DEFERRED_SHADING.md), [M08](M08_SHADOWS.md), [M09](M09_GLOBAL_ILLUMINATION.md), [M10](M10_FOLIAGE.md), [M11](M11_WATER_ICE.md), [M12](M12_DEPTH_OF_FIELD.md), [M13](M13_FOG_LOCAL_LIGHTS.md), [M24](M24_WEB_INTEGRATION.md), [M25](M25_ASSET_RESIDENCY.md) and any graduated features in the release preset.
- Enables: recurring regression checks and release certification.

## Requirements

### M14a · Start now
- [ ] R1 [lead]: Confirm A3 hardware, browser, quality, output and power mode. Record owner decisions. Align profiles, tier defaults and controller targets. Explicitly label unconfirmed and ungated runs.
- [ ] R2 [test]: Extend the benchmark to support isolated and moving throughput runs, separate cold start, raw frame samples, per-pass and whole-frame median/p95, CPU, timing source, render scale, caps and preset. Preserve reports by build and device.
- [ ] R3 [test]: Implement `pnpm bench all --gate`. Fail on missing evidence, unsupported required metrics, profile mismatch, over-budget pass or frame, or quality below the agreed floor. Never certify a different adapter through a scalar factor.

### M14b · Repeat on integration
- [ ] R4 [gpu]: Maintain minimal device-specific workarounds with reproducer, affected configurations, test and removal condition. Check fallback paths, timer precision and constrained memory.
- [ ] R5 [test]: Run a 30-minute path with seeded edits. At matching scene state after warmup require ≤5% growth in tracked live bytes, no unexpected device loss and pacing within acceptance. Archive long frames and thermal trends.

### M14c · Release
- [ ] R6 [lead]: Audit actual shipped entries, optional payloads, GPU peaks and all supported presets. Freeze a report for each named reference configuration. Distinguish full scenes from pass microbenchmarks.

## Verification (built right)
- [ ] V1: M14a fixtures demonstrate pass, over-budget, missing query, null factor and wrong-device outcomes. Check percentile calculations against known samples.
- [ ] V2: M14c reports demonstrate independent CPU, GPU, throughput, visual and presentation results on every confirmed profile. A missing measurement remains open.
- [ ] V3: M14b runs default and minimum-capability goldens per preset, and documents intentionally different algorithms against their own references.
- [ ] V4: M14b soak passes on a desktop and a phone. M14c links the retained reports.

## Validation (built the right thing)
- [ ] VA1: Owner builds a tiny diorama toy (place walls, lanterns, a pond) on top of the public API in one sitting and judges the foundation effortless to build on.
- [ ] VA2: Owner plays it on a phone and a desktop and finds both smooth.

## Log
- 2026-12-16: Record created.
