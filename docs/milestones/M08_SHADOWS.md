# M08: Sun shadows

**State:** In progress
**Goal:** Stable, soft sun shadows with a moving sun, on thin intersecting geometry: SDSM-fitted PCF/PCSS, shadow TAA and screen-space contact shadows.

## Relations
- Depends on: [M07](M07_DEFERRED_SHADING.md)
- Enables: [M09](M09_GLOBAL_ILLUMINATION.md), [M10](M10_FOLIAGE.md), [M13](M13_FOG_LOCAL_LIGHTS.md)
- Sources: Tiny Glade note §5 (PCF/PCSS, shadow TAA, contact shadows, dual sampler), §11b (SDSM, receiver mask), §13 (why not VSM/MSM). [h3r2tic ray-march gist](https://gist.github.com/h3r2tic/9c8356bdaefbe80b1a22ae0aaee192db). Architecture §6
- Skills: `gpu-gems` (`lighting-shadows.md`), `shader-craft` (`sdf-light-gi.md`)

## Requirements
Lanes: `shadow` (R1–R8), `test` (R9). Runs in parallel with [M12](M12_DEPTH_OF_FIELD.md).

- [x] R1 [shadow]: SDSM: a compute min/max depth reduction over the camera depth (atomicMin/Max on float bits), fitting 2 (low tier) to 4 (high tier) cascades to the visible depth range. Shadow-caster culling uses the M06 multi-view cull (M06 R13).
- [ ] R2 [shadow]: Receiver-mask culling: skip casters whose shadow cannot land on any required receiver, including fog and GI (§11b), using a coarse light-space receiver mask built from the depth reduction.
- [x] R3 [shadow]: Shadow maps `depth32float`, one array layer per cascade, rendered with the M06 indirect path. Normal-offset bias plus slope bias, as named constants.
- [x] R4 [shadow]: PCF (Poisson or rotated grid, blue-noise rotated) + PCSS blocker search for contact hardening. Tap count per tier.
- [x] R5 [shadow]: Shadow TAA: mean and second moment from the PCF taps already fetched, history clipped to that variance box, box shrinking as penumbra grows (§5). History lives in the graph's history resources.
- [x] R6 [shadow]: Contact shadows: a screen-space march toward the sun, 3–4 taps with jittered angles. The "dual sampler" uses one `textureGather` on depth: max of 4 for the intersection test, min for the thickness test (architecture §6).
- [x] R7 [shadow]: Expose screen visibility (`r8unorm` render target or supported compute intermediate) for M07 plus world-space cascade maps, transforms and valid coverage for M09 and M13. Mark missing coverage explicitly.
- [x] R8 [shadow]: Debug: view mode `shadow`, cascade colors, debug-draw of cascade frusta, constants exposed in the overlay.
- [x] R9 [test]: Scene `shadow-thin-walls.json` (roofs and walls intersecting at 2 cm), built with the M07 cottage generator.

## Verification (built right)
- [ ] V1: `pnpm test:gpu` goldens: `shadow-thin-walls` (roofs and walls intersecting at 2 cm) shows no light leaks or acne at 4 sun angles.
- [x] V2: Crawl test: the sun animates over 120 fixed steps with a static camera. The mean frame-to-frame luminance delta in shadowed regions is ≤ 1/255 (no crawling).
- [ ] V3: Contact shadows: brick-gap golden at grazing sun; disabling the pass changes the capture (the test fails if contact shadows do nothing).
- [ ] V4: `pnpm bench bricks-1m` (Desktop-mid budget, dev profile): total shadows ≤ 1.0 ms. Laptop-iGPU (low tier) ≤ 1.5 ms is checked by the owner in M14.
- [x] V5: `--caps=min` path renders the same golden within tolerance.

- [ ] V6: Compare receiver masking on and off for a hidden caster affecting an off-screen GI hit and a visible fog shaft. Verify reverse-Z extrema with known depths, maximum nearest and minimum farthest.

## Validation (built the right thing)
- [ ] VA1: Owner watches a full day cycle in `bricks-1m` and sees no shimmer, crawl or popping cascade seams.

## Log
- 2026-12-16: Record created.
- 2026-12-17, M08 R1–R8 V1–V6, shadow lane (Sprint 2), on 50c010a with uncommitted changes. Scenes `shadow-thin-walls` (hours 7, 10, 12, 15.5, 17), `cottage` (crawl, hour 15 + 120 steps of 1/1200 h), `bricks-1m` (static orbit camera, 120–300 frames after 60–120 warmup). Dev profile, Chromium, NVIDIA Lovelace, tier high (4 cascades, 1024²) unless noted, 1920×1080 at scale 1; goldens on SwiftShader 256², full and `--caps=min`. `pnpm check` pass. `pnpm test:lighting` pass: receiver mask on/off delta 0, contact on/off delta 0.00066 (V3 inactive check), crawl mean 0.054/255 over 1.93 M shadowed samples (V2), SDSM range equals the depth readback extrema exactly (V6 reverse-Z part). `pnpm test:gpu shadow-thin-walls` passed at all 4 sun angles, full and min, before the concurrent M07 sky and timeline edits; afterwards every lit golden drifts at non-noon hours by the same amount at full and min caps (V5 parity holds, V1 awaits a re-baseline by the lead). V4 fails: `shadow.maps` p50 23.1 → 4.5 ms after receiver cells limited to the cascade the resolve picks (12.9 ms) and per-view fast-path slot counters in `compact.wgsl`; the cull alone fell from 7.2 ms, draws are ~2.9 ms for 4 cascades. An affine OBB view test reached 3.8 ms but costs 150 B gz in the 12 KB gpu bundle and was dropped. Low tier (2 cascades, 512²) was 9.7 ms before the slot fix. Later runs were invalid: the GPU throttled (210 MHz, 78 °C) under other lanes' load. The 1.0 ms budget needs fewer caster instances (aggregated wall casters or cached cascades). R2 stays partial: the mask covers on-screen receivers only, and GI turns it off; fog has no flag yet. V6 GI and fog comparison is blocked on M09 and M13. V1 and V3 lack a brick-gap close-up golden. Captures for owner review are in the sprint scratchpad (not durable). Verdict: in progress; owner VA1 pending.
