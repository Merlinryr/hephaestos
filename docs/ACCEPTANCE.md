# Acceptance and budgets

[Roadmap A3](ROADMAP.md) · [M14 gates](milestones/M14_DEVICE_MATRIX.md) · [Pass allocations](research/2026-12-16_HEPHAESTOS_ARCHITECTURE.md#5-frame-budget) · [Workflow](WORKFLOW.md)

This is the target contract as of 2026-12-17. The [profiles](../bench/profiles.json) mirror this matrix, every one marked `unconfirmed` until M14a R1 records owner decisions. M14a must still reconcile the profiles and controller with approved targets. A quality tier describes features and resolution. A device profile describes hardware, browser and a timing target. Always report both.

## Provisional reference matrix

| Profile | Reference and browser | Output for comparison | fps | Frame period | CPU p95 | GPU p95 |
|---|---|---|---:|---:|---:|---:|
| desktop-mid | RTX 3060 or RX 6600, Chrome | 1920×1080 | 120 | 8.33 ms | 4 ms | 7 ms |
| laptop-igpu | Iris Xe or Radeon 780M, Chrome | 1920×1080 | 60 | 16.67 ms | 6 ms | 14 ms |
| apple | M1, Safari 26 | 1920×1080 plus native Retina report | 60 | 16.67 ms | 5 ms | 14 ms |
| phone | Snapdragon 8 Gen 2 Chrome and iPhone 15 Safari 26 | native viewport, low output cap | 60 | 16.67 ms | 5 ms | 14 ms |
| constrained | M14a to name hardware | low output cap | 30 | 33.33 ms | 8 ms | 28 ms |

Confirm actual models and browsers in M14a. Record physical pixel dimensions, CSS dimensions, DPR, render scale, tier, effect list and power mode. Use the exact period 1000/fps in calculations. CPU encoding and GPU execution overlap. Never add their medians or sum pass percentiles to infer frame time.

## Performance evidence

1. **Isolation.** Pin scene hash, camera, inputs, seed, build and tier. Use scale 1 at fixed output for pass budgets. Log cold startup separately. Warm up 120 frames, then collect at least 300 frames per run, three runs per variant, alternating order. Keep raw samples and report median and p95 per run. Gate on the worst run p95. These are proposed M14 procedures.
2. **Throughput.** Measure a moving path with bounded frames in flight and no per-frame CPU wait. Count completed frames per elapsed second including final drain. Record CPU, whole GPU and per-pass time separately. A [timestamp](https://webgpufundamentals.org/webgpu/lessons/webgpu-timing.html) measures scoped work. Without queries, label queue completion as elapsed time and leave GPU-only gates unverified. Report timer resolution and developer flags.
3. **Experience.** Replay in a visible tab under normal browser settings with dynamic resolution. Require sustained throughput at target in the throughput run, CPU and GPU p95 within profile and acceptable images at the minimum scale. For presentation report refresh ceiling, rAF interval p95 and fraction above 1.5× the slower of target period and display period. Proposed limit 1% in foreground steady state. rAF is a pacing proxy. A display cap alone cannot prove or disprove faster rendering.
4. **Stress.** Report cold start, edits, camera cuts, resize, loss/restore and 30-minute thermal soak separately. Retain outliers and explain them. A fixed synthetic scene cannot certify a complete preset. A lower scale or disabled effect requires a new labeled result.

The [bench](../tools/bench.mjs) uses a development flag, 1080p, isolated runs with a separate cold start and an optional moving run. It reports raw samples, per-pass and whole-frame median/p95, CPU, tracked GPU bytes, caps and preset. The [gate](../tools/gate.mjs) checks the worst run's p95. A null dev factor, an unconfirmed profile or a missing quality floor means **ungated**. A scalar factor cannot certify another GPU. M14a owns the missing measurements. Keep a portable preset test alongside minimum-capability emulation.

## Weight and memory

- Current [size check](../tools/size.mjs) limits gzip KiB to core 60, GPU standalone 12, debug-only 30 and base WASM 60. GPU overlaps core. Proposed standard renderer ceiling 150 KiB total initial JS including core. Report optional WASM, shaders, workers, assets and dynamically loaded chunks separately. Record real page transfer size as well as build size.
- Proposed peak live GPU allocations by tier are low 128 MiB, mid 256 MiB and high 512 MiB. Include buffers, textures, mips, layers, staging, retained pools and replacement overlap. Count shared physical slots once. Report untracked browser and driver memory as unknown. Do not equate this estimate with device VRAM.
- Current [tier settings](../packages/engine/src/gpu/tier.ts) cap output pixels at 720p, 1440p and 4K equivalents. Minimum linear scales are 0.5, 0.6 and 0.7 respectively. Dynamic resolution reduces pixel work but leaves many geometry and simulation costs intact.
- Example at 1080p. A 20 B/px G-buffer including depth costs 39.55 MiB. Each full-size RGBA16F surface costs 15.82 MiB. Four 2048² depth32float layers cost 64 MiB. Price the simultaneous live set before adding history. M25 owns eviction and peak accounting.

## Visual and simulation checks

| Question | Required comparison |
|---|---|
| Did a deterministic path regress? | Same fixture, seed, frame and tier on SwiftShader. Mean absolute normalized channel error ≤0.005 and ≤0.1% of pixels with any channel error above 8/255. Exact when explicitly required. |
| Is a feature fallback equivalent? | Use the same threshold for identical algorithms. For changed algorithms approve separate per-tier references and state the acceptable loss before measuring. Minimum caps do not emulate mobile speed. |
| Is static history stable? | After convergence, mean absolute frame delta ≤1/255 on a static scene. Pin exposure, seed and jitter sequence. Also run a moving, jittered test. |
| Does an LOD pop? | Compare matched camera paths against full geometry. Measure silhouettes and excess temporal change after reprojection, mask disocclusions separately and inspect transition frames. |
| Does lighting agree? | Default ≤5% mean relative luminance error in linear light for reference tests. Divide by max(reference luminance, 0.01 × reference white). Lock exposure, sample counts, masks and white. Report dark regions and leaks separately. |
| Is simulation stable? | Replay fixed inputs. Report drift, finite values and domain metrics such as divergence, penetration or constraint error. Use tolerances declared in the record. |

Where a record sets a more specific threshold, use it for that fixture. Document any change before rerunning, preserving prior results and the reason.
