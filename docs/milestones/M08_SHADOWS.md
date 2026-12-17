# M08: Sun shadows

**State:** Planned
**Goal:** Stable, soft sun shadows with a moving sun, on thin intersecting geometry: SDSM-fitted PCF/PCSS, shadow TAA and screen-space contact shadows.

## Relations
- Depends on: [M07](M07_DEFERRED_SHADING.md)
- Enables: [M09](M09_GLOBAL_ILLUMINATION.md), [M10](M10_FOLIAGE.md), [M13](M13_FOG_LOCAL_LIGHTS.md)
- Sources: Tiny Glade note §5 (PCF/PCSS, shadow TAA, contact shadows, dual sampler), §11b (SDSM, receiver mask), §13 (why not VSM/MSM). [h3r2tic ray-march gist](https://gist.github.com/h3r2tic/9c8356bdaefbe80b1a22ae0aaee192db). Architecture §6
- Skills: `gpu-gems` (`lighting-shadows.md`), `shader-craft` (`sdf-light-gi.md`)

## Requirements
Lanes: `shadow` (R1–R8), `test` (R9). Runs in parallel with [M12](M12_DEPTH_OF_FIELD.md).

- [ ] R1 [shadow]: SDSM: a compute min/max depth reduction over the camera depth (atomicMin/Max on float bits), fitting 2 (low tier) to 4 (high tier) cascades to the visible depth range. Shadow-caster culling uses the M06 multi-view cull (M06 R13).
- [ ] R2 [shadow]: Receiver-mask culling: skip casters whose shadow cannot land on any required receiver, including fog and GI (§11b), using a coarse light-space receiver mask built from the depth reduction.
- [ ] R3 [shadow]: Shadow maps `depth32float`, one array layer per cascade, rendered with the M06 indirect path. Normal-offset bias plus slope bias, as named constants.
- [ ] R4 [shadow]: PCF (Poisson or rotated grid, blue-noise rotated) + PCSS blocker search for contact hardening. Tap count per tier.
- [ ] R5 [shadow]: Shadow TAA: mean and second moment from the PCF taps already fetched, history clipped to that variance box, box shrinking as penumbra grows (§5). History lives in the graph's history resources.
- [ ] R6 [shadow]: Contact shadows: a screen-space march toward the sun, 3–4 taps with jittered angles. The "dual sampler" uses one `textureGather` on depth: max of 4 for the intersection test, min for the thickness test (architecture §6).
- [ ] R7 [shadow]: Expose screen visibility (`r8unorm` render target or supported compute intermediate) for M07 plus world-space cascade maps, transforms and valid coverage for M09 and M13. Mark missing coverage explicitly.
- [ ] R8 [shadow]: Debug: view mode `shadow`, cascade colors, debug-draw of cascade frusta, constants exposed in the overlay.
- [x] R9 [test]: Scene `shadow-thin-walls.json` (roofs and walls intersecting at 2 cm), built with the M07 cottage generator.

## Verification (built right)
- [ ] V1: `pnpm test:gpu` goldens: `shadow-thin-walls` (roofs and walls intersecting at 2 cm) shows no light leaks or acne at 4 sun angles.
- [ ] V2: Crawl test: the sun animates over 120 fixed steps with a static camera. The mean frame-to-frame luminance delta in shadowed regions is ≤ 1/255 (no crawling).
- [ ] V3: Contact shadows: brick-gap golden at grazing sun; disabling the pass changes the capture (the test fails if contact shadows do nothing).
- [ ] V4: `pnpm bench bricks-1m` (Desktop-mid budget, dev profile): total shadows ≤ 1.0 ms. Laptop-iGPU (low tier) ≤ 1.5 ms is checked by the owner in M14.
- [ ] V5: `--caps=min` path renders the same golden within tolerance.

- [ ] V6: Compare receiver masking on and off for a hidden caster affecting an off-screen GI hit and a visible fog shaft. Verify reverse-Z extrema with known depths, maximum nearest and minimum farthest.

## Validation (built the right thing)
- [ ] VA1: Owner watches a full day cycle in `bricks-1m` and sees no shimmer, crawl or popping cascade seams.

## Log
- 2026-12-16: Record created.
