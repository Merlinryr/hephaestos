# M09: Global illumination

**State:** Planned
**Goal:** Scale from sky and GTAO to screen-space GI and a high-tier software BVH. Validate each step against a reference and the [device matrix](../ACCEPTANCE.md).

## Relations
- Depends on: [M03](M03_RUST_CORE.md) (obvhs spike), [M07](M07_DEFERRED_SHADING.md), [M08](M08_SHADOWS.md) (world-space shadows)
- Enables: [M11](M11_WATER_ICE.md) (ice reuses the BVH)
- Sources: Tiny Glade note §7 (whole section), §13, §14. [obvhs](https://docs.rs/obvhs). Architecture §6 (GI, denoiser, SH rows)
- Skills: `gpu-gems` (`lighting-shadows.md`, `gpgpu.md`), `shader-craft` (`sdf-light-gi.md`)

## Delivery stages

1. Establish sky + GTAO and a repeatable reference scene. Measure contact detail separately from bounce light.
2. Add screen-space tracing with reprojection, disocclusion rejection and sky fallback. Measure error and cost before adding BVH traversal.
3. Validate BVH construction, reference mode and off-screen radiance. Compare hybrid rendering with stage 2 at equal resolution. Keep the low path independent of BVH downloads. Evaluate probe caching separately through M15.

## Requirements
Lanes: `gi` (R1–R12; owns `crates/heph/src/bvh/`), `test` (R13). Runs in parallel with [M10](M10_FOLIAGE.md) and [M13](M13_FOG_LOCAL_LIGHTS.md).

- [ ] R1 [gi]: Proxy geometry: low-poly proxies per mesh (authored or the lowest LOD), roofs included (§7, v1.16).
- [ ] R2 [gi]: BVH build in wasm: `obvhs` only after a WASM runtime retest fixes the M03 timer trap and measures a separate module or a minimal SAH binned BVH2 in Rust. Collapsed to CWBVH (80 B/node) or BVH4 if CWBVH decoding is too costly in WGSL (decide by benchmark, log it). Built in a worker (M03 jobs), refit on edits, full rebuild when refit quality drops. Refit policy is Hephaestos design: the Tiny Glade note §15 lists it as not found.
- [ ] R3 [gi]: Upload the BVH to a storage buffer. WGSL traversal in compute with a private-memory stack, u32 indices and bit operations, floating-point ray math.
- [ ] R4 [gi]: Ray generation at quarter resolution: 1 cosine-hemisphere ray per 4×4 block, blue-noise rotated per frame (§7).
- [ ] R5 [gi]: Tracing order: screen-space march first. On failure, BVH trace. Reproject visible hits into previous linear opaque lighting, validating depth and normals. For off-screen hits approximate diffuse radiance as emission + albedo/π × (sky irradiance + visibility × direct sun irradiance × max(0, N·L)). Query M08 world-space shadows within valid coverage, otherwise use a bounded proxy shadow ray or a documented sky-only fallback. Never sample screen visibility outside its domain.
- [ ] R6 [gi]: Encode radiance as L1 SH in 3 `rgba16float` textures. Spatial reconstruct of 8 quarter-res rays, then a full-res cross-bilateral resolve against normals (§7).
- [ ] R7 [gi]: Denoiser (ReBLUR-style, 3 passes): new samples; reproject + gap-fill; tiny spatial blur fed back into history. Ping-pong textures, no read-while-write race (architecture §6). Blur radius shrinks as sample count grows.
- [ ] R8 [gi]: GTAO at half res as the bilateral edge-stopping weight, plus ~0.2× AO multiplied back in for contact detail (§7).
- [ ] R9 [gi]: Multi-bounce: rays read last frame's pre-fog opaque lighting with bounded feedback and invalidation on edits, so bounces accumulate over time (§7).
- [ ] R10 [gi]: Tiers: `high` full pipeline; `mid` screen-space with sky fallback, optionally compare sparse BVH misses at one ray per 32 pixels; `low` GTAO + sky ambient only. Switching tier does not leak history artefacts.
- [ ] R11 [gi]: Reference mode: a progressive path tracer (~3 bounces) over the same BVH, toggled through `__heph`, used to compare against (§7: "very important to have it on hand").
- [ ] R12 [gi]: Debug: view modes `gi`, `ao`, `gi-samples`, `bvh-heat` (traversal steps per pixel).
- [ ] R13 [test]: Scene `gi-cornell-cottage.json`: one M07 cottage interior with a single window, sun through it, colored walls.

## Verification (built right)
- [ ] V1: `cargo test -p heph bvh` → traversal results equal brute-force ray/triangle on 10k random rays.
- [ ] V2: WGSL traversal matches the Rust traversal on the same ray set (compute readback test in `pnpm test:gpu`).
- [ ] V3: Reference comparison: `gi-cornell-cottage` after 256 converged frames vs. the reference mode after 4,096 samples → mean relative luminance error ≤ 5% (logged per release).
- [ ] V4: Edit test: delete a wall during play. GI settles within 30 frames with no "phantom shadow" left (§7 DDGI failure) in the capture diff.
- [ ] V5: `pnpm bench bricks-1m` (Desktop-mid budget, dev profile): GI total ≤ 1.5 ms; BVH refit for a 1k-brick edit ≤ 4 ms in a worker with no main-thread hitch over 1 ms.
- [ ] V6: Each tier renders its golden; `--caps=min` matches within tolerance.

- [ ] V7: Test a sun-occluded surface with nonzero sky, out-of-cascade hits and a bright fog or glass overlay. Verify sky survives shadowing and overlays never enter bounce history. Report each delivery stage independently.

## Validation (built the right thing)
- [ ] VA1: Owner compares interior bounce light in a cottage at noon and sunset to the reference mode and accepts it.
- [ ] VA2: The GI stays stable (no flashing in crevices, no metallic sheen, §7 screen-probe failures) during a 60 s fly-through.

## Log
- 2026-12-16: Record created.
