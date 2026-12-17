# M07: Deferred shading and display

**State:** In progress
**Goal:** A thin deferred pipeline: G-buffer, a handful of materials, an art-directed sun and sky, TAA/TAAU and an AgX display transform. All lighting milestones build on it.

## Relations
- Depends on: [M06](M06_GPU_DRIVEN_GEOMETRY.md)
- Enables: [M08](M08_SHADOWS.md), [M09](M09_GLOBAL_ILLUMINATION.md), [M10](M10_FOLIAGE.md), [M12](M12_DEPTH_OF_FIELD.md)
- Sources: Tiny Glade note §2, §3 (thin G-buffer), §6 (sky), §10 (TAA, TGSR, display). Architecture D9, §5
- Skills: `gpu-gems` (`materials-rendering.md`, `image-post.md`), `shader-craft` (`color-post.md`, `noise-aa-textures.md`)

## Requirements
Lanes: `lead` (R1), `shade` (R2–R8), `rust` + `test` (R9).

- [x] R1 [lead]: G-buffer layout, frozen before M06 starts (M06 R12 writes it). Changes go through the lead. Layout: RT0 `rgba8unorm` albedo + AO-bake, RT1 `rgba16uint` octahedral normal (2×16) + roughness + material id, RT2 `rg16float` velocity, depth `depth32float`. ≤ 20 bytes per pixel including depth. `GBUFFER` in `gpu/conventions.ts`, next to `DEPTH_FORMAT` (`schema/layouts.json` holds structs only).
- [x] R2 [shade]: Material table: ≤ 16 hand-made materials in a storage buffer (albedo tint, roughness, procedural detail params). Per-vertex procedural attributes (e.g. signed distance to an opening, §3) are supported through one spare vertex channel.
- [x] R3 [shade]: Deferred lighting compute pass: sun (Lambert + GGX), hemisphere sky ambient, hooks for shadow, AO and GI inputs (white or black textures until M08/M09 land). Local lights through `localLights(p, n, v)` in `shaders/shading/local_lights.wgsl`, a stub returning 0 whose ownership passes to the `fog` lane in M13. Output `rgba16float` HDR named `hdr`. Provide an optional pre-fog opaque lighting history for M09 and a separate post-fog snapshot producer for M11/M16. Allocate only when consumed.
- [x] R4 [shade]: Sky: no physical atmosphere. Time-of-day timelines (keyframed colors and intensities, lerped) as JSON in the scene. Sun direction from time. Sky drawn where depth == 0 (§6).
- [x] R5 [shade]: TAA: Halton(2,3) jitter in `FrameUniforms`, velocity reprojection including previous object transforms and unjittered motion, invalid history rejection on spawn, edits and camera cuts, YCoCg variance clipping, history in a graph history resource. Jitter off when the clock is `'stepping'`, so goldens stay deterministic.
- [x] R6 [shade]: TAAU: render at render scale (from M04 R9), resolve to output size in the TAA pass. One pass, no separate upscaler (lighter than TGSR, §10).
- [x] R7 [shade]: Display transform: exposure, then analytic AgX, then sRGB encode, written to the canvas. One `display.wgsl`, so a Tony McMapface LUT can replace it later.
- [x] R8 [shade]: Debug: view modes `albedo`, `roughness`, `material`, `velocity`. The `lit` mode from M05 now shows the deferred result.
- [x] R9 [rust]: Procedural cottage generator (brick walls from M06, openings, pitched roof, plank floor), and [test] scenes `cottage.json`, `material-sphere-grid.json`.

## Verification (built right)
- [x] V1: G-buffer size ≤ 20 B/px, checked by a unit test over the format table.
- [ ] V2: `pnpm test:gpu` goldens (`'stepping'` clock, jitter off): `debug-room` and `bricks-occlusion-golden` lit at 3 times of day; `material-sphere-grid` (roughness × material).
- [x] V3: TAA ghosting test: a box moving 10 px/frame over a contrasting background leaves no trail after 8 frames (≤ 2/255 mean diff vs. no-TAA reference in the trail region).
- [ ] V4: `pnpm bench bricks-1m` (Desktop-mid budget, dev profile, 1080p): G-buffer ≤ 1.4 ms, lighting + sky ≤ 0.5 ms, TAA + display ≤ 0.4 ms.
- [x] V5: At render scale 0.5, TAAU output on a static scene converges within 16 frames to ≤ 2% mean error vs. scale 1.0.

- [x] V6: Replay a moving instance, spawn, camera cut, resize and tier switch. Verify motion and history reset with jitter enabled. Check no unused lighting or refraction copy in a minimal scene.

## Validation (built the right thing)
- [ ] VA1: Owner compares a sunset in `bricks-1m` to Tiny Glade reference shots for the look of soft light and color, and accepts it as the base to build on.
- [ ] VA2: On the Phone reference device, the scene runs at display refresh with dynamic resolution and reads as clean (no shimmering edges).

## Log
- 2026-12-16: Record created.
- 2026-12-17: R1 and V1 done before M06 starts. The layout lives in `GBUFFER` in `gpu/conventions.ts`, not `schema/layouts.json`, which generates structs only. The bytes-per-texel table moved there too (`TEXEL_BYTES`), replacing the copies in `graph/pool.ts` and `debug/readback.ts`.
- 2026-12-17: R2–R8, V3, V5, V6 done; V2 and V4 open. shade lane, base 50c010a, dirty tree (Sprint 2: owner WIP plus M08 and Cottage lanes). Code: `render/shading/index.ts` (material table, time-of-day timeline, pass list), `shaders/shading/light.wgsl` (sun GGX + Lambert, hemisphere ambient, sky where depth == 0), `shaders/post/taa.wgsl` (Halton(2,3) jitter, YCoCg clip, TAAU at output size), `shaders/post/display.wgsl` (exposure, AgX, sRGB). The material table also takes `roughness`, which replaces the G-buffer value when > 0. `__heph.taa(false)` sets the TAA history weight to 0 for an A/B check. Budgets in `bench/profiles.json` desktop-mid are `lighting.` 0.5 ms and `post.` 0.4 ms. Sunset retune after the Cottage lane's report: a warmer 17 h key, a new 18 h key, the sun tint on the horizon fades once the sun has set, and ground bounce follows sun power.
  - Evidence: SwiftShader via `tools/browser.mjs`, 256×256, `tier=low`, `pnpm test:lighting` (`tests/gpu/lighting.mjs`). V3: trail 0 against no TAA (≤ 2/255), box at 10 px/frame, stepping clock, jitter off. V5: scale 0.5 against 1.0 after 16 running frames, error 0.0015 (≤ 0.02). V6: running clock, jitter on. The first frame after a camera cut, spawn, resize to 200×160 or a low→mid tier switch matches no TAA at 0.0015 / 0.0003 / 0.0015 / 0.0007. With history rejection disabled, the same cases measure 0.0030 / 0.0010 / 0.0029 / 0.0034, and the thresholds sit between the two. A minimal scene allocates no `lighting.history` and no `hdr.opaque`. `pnpm check` green. `pnpm test:gpu` and `--caps=min`: noon goldens pass. The other lit goldens fail only because of the sunset retune, and candidates wait for the lead.
  - V4 (ungated): `pnpm bench bricks-1m --deferred`, dev profile (RTX 40-series, unconfirmed), 1080p, tier high, 3×300 frames. Medians: G-buffer (`geometry.prepass` + `hzb` + `late`) 3.2 ms, over the 1.4 ms budget (an M06 miss already recorded); `lighting.deferred` 0.12 ms (≤ 0.5); `post.taa` + `post.display` 0.38 ms (≤ 0.4, but p95 0.6). Report under `bench/reports/chromium-nvidia-lovelace/50c010a-dirty/`.
  - Verdict: pass for the ticked items. V2 is blocked until the lead approves the 9 candidate goldens. V4 stays ungated until desktop-mid is measured. Limits: V3 runs with jitter off. The moving-instance case with jitter on is covered only through velocity rejection. VA1 and VA2 are for the owner.
- 2026-12-17: R9 done. rust + test lane (Sprint 2), base 50c010a, dirty tree. `showcase.ts` builds the vignette (roof boards pitched 0.61 rad, 20-plank floor, gable, trim, chimney, trees, fence, garden); each wall goes with its door and window openings to the Rust running-bond generator, which drops bricks overlapping an opening. Mode `thin` adds the 2 cm wall and roof plate for M08 R9. Instances: `cottage` 1734, `material-sphere-grid` 17, `shadow-thin-walls` 1445. New Rust test `cottage_front_wall_keeps_door_and_windows_clear`. `pnpm test:gpu cottage material-sphere-grid shadow-thin-walls` 6/6 at 0.000% before the M07 sunset retune; cargo 8 pass; `pnpm size` within budget. Open with `/?scene=cottage&hour=8|12|17`. Limits: roof and floor are built in TypeScript; a Rust roof job needs a `schema/` layout first. Captures are in the session scratchpad only; owner VA pending. (Entry restored by the lead after the shade lane's rebuild of this file dropped it.)
