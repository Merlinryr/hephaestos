# M07: Deferred shading and display

**State:** Planned
**Goal:** A thin deferred pipeline: G-buffer, a handful of materials, an art-directed sun and sky, TAA/TAAU and an AgX display transform. All lighting milestones build on it.

## Relations
- Depends on: [M06](M06_GPU_DRIVEN_GEOMETRY.md)
- Enables: [M08](M08_SHADOWS.md), [M09](M09_GLOBAL_ILLUMINATION.md), [M10](M10_FOLIAGE.md), [M12](M12_DEPTH_OF_FIELD.md)
- Sources: Tiny Glade note §2, §3 (thin G-buffer), §6 (sky), §10 (TAA, TGSR, display). Architecture D9, §5
- Skills: `gpu-gems` (`materials-rendering.md`, `image-post.md`), `shader-craft` (`color-post.md`, `noise-aa-textures.md`)

## Requirements
Lanes: `lead` (R1), `shade` (R2–R8), `rust` + `test` (R9).

- [x] R1 [lead]: G-buffer layout, frozen before M06 starts (M06 R12 writes it). Changes go through the lead. Layout: RT0 `rgba8unorm` albedo + AO-bake, RT1 `rgba16uint` octahedral normal (2×16) + roughness + material id, RT2 `rg16float` velocity, depth `depth32float`. ≤ 20 bytes per pixel including depth. `GBUFFER` in `gpu/conventions.ts`, next to `DEPTH_FORMAT` (`schema/layouts.json` holds structs only).
- [ ] R2 [shade]: Material table: ≤ 16 hand-made materials in a storage buffer (albedo tint, roughness, procedural detail params). Per-vertex procedural attributes (e.g. signed distance to an opening, §3) are supported through one spare vertex channel.
- [ ] R3 [shade]: Deferred lighting compute pass: sun (Lambert + GGX), hemisphere sky ambient, hooks for shadow, AO and GI inputs (white or black textures until M08/M09 land). Local lights through `localLights(p, n, v)` in `shaders/shading/local_lights.wgsl`, a stub returning 0 whose ownership passes to the `fog` lane in M13. Output `rgba16float` HDR named `hdr`. Provide an optional pre-fog opaque lighting history for M09 and a separate post-fog snapshot producer for M11/M16. Allocate only when consumed.
- [ ] R4 [shade]: Sky: no physical atmosphere. Time-of-day timelines (keyframed colors and intensities, lerped) as JSON in the scene. Sun direction from time. Sky drawn where depth == 0 (§6).
- [ ] R5 [shade]: TAA: Halton(2,3) jitter in `FrameUniforms`, velocity reprojection including previous object transforms and unjittered motion, invalid history rejection on spawn, edits and camera cuts, YCoCg variance clipping, history in a graph history resource. Jitter off when the clock is `'stepping'`, so goldens stay deterministic.
- [ ] R6 [shade]: TAAU: render at render scale (from M04 R9), resolve to output size in the TAA pass. One pass, no separate upscaler (lighter than TGSR, §10).
- [ ] R7 [shade]: Display transform: exposure, then analytic AgX, then sRGB encode, written to the canvas. One `display.wgsl`, so a Tony McMapface LUT can replace it later.
- [ ] R8 [shade]: Debug: view modes `albedo`, `roughness`, `material`, `velocity`. The `lit` mode from M05 now shows the deferred result.
- [ ] R9 [rust]: Procedural cottage generator (brick walls from M06, openings, pitched roof, plank floor), and [test] scenes `cottage.json`, `material-sphere-grid.json`.

## Verification (built right)
- [x] V1: G-buffer size ≤ 20 B/px, checked by a unit test over the format table.
- [ ] V2: `pnpm test:gpu` goldens (`'stepping'` clock, jitter off): `debug-room` and `bricks-occlusion-golden` lit at 3 times of day; `material-sphere-grid` (roughness × material).
- [ ] V3: TAA ghosting test: a box moving 10 px/frame over a contrasting background leaves no trail after 8 frames (≤ 2/255 mean diff vs. no-TAA reference in the trail region).
- [ ] V4: `pnpm bench bricks-1m` (Desktop-mid budget, dev profile, 1080p): G-buffer ≤ 1.4 ms, lighting + sky ≤ 0.5 ms, TAA + display ≤ 0.4 ms.
- [ ] V5: At render scale 0.5, TAAU output on a static scene converges within 16 frames to ≤ 2% mean error vs. scale 1.0.

- [ ] V6: Replay a moving instance, spawn, camera cut, resize and tier switch. Verify motion and history reset with jitter enabled. Check no unused lighting or refraction copy in a minimal scene.

## Validation (built the right thing)
- [ ] VA1: Owner compares a sunset in `bricks-1m` to Tiny Glade reference shots for the look of soft light and color, and accepts it as the base to build on.
- [ ] VA2: On the Phone reference device, the scene runs at display refresh with dynamic resolution and reads as clean (no shimmering edges).

## Log
- 2026-12-16: Record created.
- 2026-12-17: R1 and V1 done before M06 starts. The layout lives in `GBUFFER` in `gpu/conventions.ts`, not `schema/layouts.json`, which generates structs only. The bytes-per-texel table moved there too (`TEXEL_BYTES`), replacing the copies in `graph/pool.ts` and `debug/readback.ts`.
