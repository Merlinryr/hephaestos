# M10: Foliage

**State:** Planned
**Goal:** Dense trees and grass without overdraw blow-up: depth-offset leaf billboards drawn in approximate front-to-back order from a GPU counting sort, plus a scalable grass system.

## Relations
- Depends on: [M06](M06_GPU_DRIVEN_GEOMETRY.md), [M07](M07_DEFERRED_SHADING.md), [M08](M08_SHADOWS.md) (caster path)
- Enables: [M14](M14_DEVICE_MATRIX.md)
- Sources: Tiny Glade note §4 (sort, chunks, 65% result), §11b (grass rewrite), §13 (indirect command spam). Architecture §6 (foliage row)
- Skills: `gpu-gems` (`geometry-nature.md` grass, trees/wind; `gpgpu.md` scan, sort)

## Requirements
Lanes: `foliage` (R1–R7), `rust` + `test` (R8). Runs in parallel with [M09](M09_GLOBAL_ILLUMINATION.md) and [M13](M13_FOG_LOCAL_LIGHTS.md).

- [ ] R1 [foliage]: Leaf cards: camera-facing billboards expanded in the vertex shader from per-leaf points. The fragment shader alpha-tests and writes a depth offset so leaf layers interleave (§4).
- [ ] R2 [foliage]: 1,024-bucket counting sort by view distance over visible leaf clusters (workgroup histogram, then a global prefix sum with a subgroup path and a workgroup fallback). Use separate dispatches for global dependencies unless a safe single-dispatch method is demonstrated.
- [ ] R3 [foliage]: Fixed-size chunks over the sorted list with a local histogram of mesh ids. A uniform chunk becomes one indirect draw; a mixed chunk one per mesh (§4). Chunk size is a named constant per tier.
- [ ] R4 [foliage]: The maximum indirect slot count is capped per tier, and empty slots have `instanceCount = 0`. Measure the cost of empty slots on each reference GPU and log it (§13 command-processor spam).
- [ ] R5 [foliage]: Grass: GPU-generated blades in tiles around the camera (compute writes instances, density by distance, fluffier cards in the distance, §11b). Wind via a scrolling noise texture shared with trees. Grass and wind are Hephaestos design: the Tiny Glade note §4 and §15 have no details.
- [ ] R6 [foliage]: Shadows: foliage casts through the M08 caster path with alpha test. Contact shadows skip leaf depth offsets that would self-shadow.
- [ ] R7 [foliage]: Debug: `overdraw` view mode shows leaves; overlay shows sort time, chunk count, empty-slot count.
- [ ] R8 [rust]: Procedural tree generator (trunk mesh + leaf-cluster points, seeded) and meadow scatter; [test] scenes `forest.json` / `meadow.json` with `-golden` variants.

## Verification (built right)
- [ ] V1: Vitest + GPU readback: the counting sort output is ordered by bucket and is a permutation of the input.
- [ ] V2: `pnpm test:gpu` goldens: `forest` scene and `meadow` grass scene, with and without `--caps=min` (no subgroups).
- [ ] V3: `pnpm bench forest`: sorted vs. unsorted (toggle) GPU time is ≤ 75% (Tiny Glade saw ~65%, §4).
- [ ] V4: `pnpm bench forest` (Desktop-mid budget, dev profile): foliage G-buffer ≤ 0.8 ms inside the 1.4 ms G-buffer budget.

## Validation (built the right thing)
- [ ] VA1: Owner flies over the `forest` scene and finds the canopy dense and stable (no sorting pops, no shimmering).

## Log
- 2026-12-16: Record created.
