# M13: Froxel fog and local lights

**State:** Planned
**Goal:** Budgeted local lights (lanterns) that light surfaces and fog cheaply, through clustered light lists and a froxel participating-media volume.

## Relations
- Depends on: [M08](M08_SHADOWS.md) (sun visibility, cascades)
- Enables: [M11](M11_WATER_ICE.md), [M14](M14_DEVICE_MATRIX.md)
- Sources: Tiny Glade note §6 (32-light cap, its removal), §11b (froxel rewrite, tiny cascaded shadow maps for fog), §13 (linear light scaling). Architecture §6 (froxel row)
- Skills: `gpu-gems` (`lighting-shadows.md` atmospheric scattering, god rays), `shader-craft` (`sdf-light-gi.md` volumetrics)

## Requirements
Lanes: `fog` (R1–R8), `test` (R9). Runs in parallel with [M09](M09_GLOBAL_ILLUMINATION.md) and [M10](M10_FOLIAGE.md).

- [ ] R1 [fog]: Light table in a storage buffer: point and spot lights (position, radius, color, intensity, flags), defined in `schema/layouts.json`. Grow within device and preset budgets. Report overflow and prioritize by projected contribution with stable tie-breaking.
- [ ] R2 [fog]: Clustered culling: a froxel grid (e.g. 16×9×24, exponential depth slices), compute builds per-cluster light index lists. `shaders/shading/local_lights.wgsl` (stub from M07 R3, now owned by `fog`) loops only over the pixel's cluster list.
- [ ] R3 [fog]: Local-light shadows: screen-space ray-marched shadows per light within a per-tier light budget, nearest lights first (§6). Lights past the budget stay unshadowed, never dark.
- [ ] R4 [fog]: Froxel volume (`rgba16float` 3D storage textures): inject density (global height fog, ground-clinging, player-controlled density) and lighting (sun via world-space M08 cascades with a documented fallback outside coverage, local lights via cluster lists), then integrate front-to-back (§11b).
- [ ] R5 [fog]: Temporal reprojection of the froxel volume with jittered slice offsets, so few slices still look smooth.
- [ ] R6 [fog]: Fog applied as its own pass on `hdr` after lighting (architecture §3b), plus `shaders/fog/apply.wgsl` for forward passes (water, M11). Sky blends to fog color.
- [ ] R7 [fog]: Tiers: `low` = analytic height fog + unshadowed clustered lights only.
- [ ] R8 [fog]: Debug: view modes `clusters` (light count heatmap), `froxel-density`, `froxel-light`.
- [ ] R9 [test]: Scene `lantern-night.json`: 200 lanterns over the cottage village, fog on, `-golden` variant with 20.

## Verification (built right)
- [ ] V1: Vitest/GPU readback: the cluster light lists match a CPU brute-force assignment for 1,000 random lights.
- [ ] V2: `pnpm test:gpu` goldens: `lantern-night` (200 lanterns in fog) and `--caps=min`.
- [ ] V3: `pnpm bench lantern-night` (Desktop-mid budget, dev profile): clustering + fog ≤ 0.3 ms; lighting cost grows sublinearly from 32 to 1,000 lights (logged).

## Validation (built the right thing)
- [ ] VA1: Owner places lanterns at night with fog on and finds the glow and light shafts cozy and stable, with no pops when a lantern is added.

## Log
- 2026-12-16: Record created.
