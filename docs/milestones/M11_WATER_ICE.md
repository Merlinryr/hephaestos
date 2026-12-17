# M11: Water and ice

**State:** Planned
**Goal:** Tiny Glade-style water and ice as forward passes after deferred lighting: cheap SSR with quad hallucination and miss compaction, fake refraction, caustics, and rough ice reflections that fall back to the GI BVH.

## Relations
- Depends on: [M09](M09_GLOBAL_ILLUMINATION.md) (BVH for ice misses), [M13](M13_FOG_LOCAL_LIGHTS.md) (fog on water), [M07](M07_DEFERRED_SHADING.md)
- Enables: [M14](M14_DEVICE_MATRIX.md)
- Sources: Tiny Glade note §8 (whole section), §12 (step counts). Architecture §6 (water rows)
- Skills: `gpu-gems` (`geometry-nature.md` water, caustics), `shader-craft` (`sdf-light-gi.md`)

## Requirements
Lanes: `water` (R1–R11), `rust` + `test` (R12).

- [ ] R1 [water]: Consume the shared M07 post-fog opaque snapshot for refraction even when M16 is absent. M22 simulation is optional. Water surface: planar mesh rendered after deferred lighting. Normals from precomputed ripple maps plus a local wave texture written by gameplay (splats from creatures or the cursor).
- [ ] R2 [water]: SSR at full res: 8 linear + 3 bisection + 1 secant step (§8).
- [ ] R3 [water]: 2×2 quad hallucination: if any ray in a quad hits, neighbours reuse its hit distance (§8).
- [ ] R4 [water]: Miss compaction: fully missed quads are appended to a buffer, then a half-res `dispatchWorkgroupsIndirect` traces only those. An off-screen hit returns black (§8).
- [ ] R5 [water]: Refraction without Snell: view ray perturbed by normals, marched 3 linear + 2 bisection steps against an underwater depth pre-pass (§8).
- [ ] R6 [water]: Caustics: wave textures thresholded and projected along the sun vector onto the underwater surfaces.
- [ ] R7 [water]: Ice: half-res rough reflection, GGX spherical-cap sampling with ~70% bias, misses compacted and traced against the M09 BVH, cross-bilateral filter weighted by roughness, hit distance and lobe width (§8).
- [ ] R8 [water]: Ice refraction: reflection lobe flipped downward, short full-res march, bilateral blur, temporal resolve. Cracks as plain meshes with sun-steered normals and Beer's-law absorption.
- [ ] R9 [water]: Tiers: `low` drops the BVH fallback and half-res miss tracing.
- [ ] R10 [water]: Debug: view modes `ssr-hits`, `ssr-misses`, `refraction-depth`.
- [ ] R11 [water]: Water applies froxel fog through `#include "fog/apply.wgsl"` (M13).
- [ ] R12 [rust]: Terrain basin generator for ponds; [test] scenes `pond.json` and `frozen-pond.json`.

## Verification (built right)
- [ ] V1: `pnpm test:gpu` goldens: `pond` (water, caustics, refraction) and `frozen-pond` (ice) at 2 times of day, plus `--caps=min`.
- [ ] V2: Miss compaction works: `stats().ssrMissQuads` equals the number of fully missed quads counted by a debug readback.
- [ ] V3: `pnpm bench pond` (Desktop-mid budget, dev profile): water + ice ≤ 0.6 ms at 1080p.

## Validation (built the right thing)
- [ ] VA1: Owner compares the pond look to Tiny Glade footage: reflections read as plausible, nothing looks shallow, no visible reflection seams.

## Log
- 2026-12-16: Record created.
