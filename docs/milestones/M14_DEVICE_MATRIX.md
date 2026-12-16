# M14: Device matrix and performance gate

**State:** Planned
**Goal:** Prove 120 fps on the reference devices and graceful tiers everywhere else, and lock budgets into automated gates so later features cannot regress them.

## Relations
- Depends on: [M08](M08_SHADOWS.md), [M09](M09_GLOBAL_ILLUMINATION.md), [M10](M10_FOLIAGE.md), [M11](M11_WATER_ICE.md), [M12](M12_DEPTH_OF_FIELD.md), [M13](M13_FOG_LOCAL_LIGHTS.md)
- Enables: building games and apps on Hephaestos
- Sources: Tiny Glade note §11 (hardware, driver workarounds), §13. ROADMAP A3. Architecture §5
- Skills: `gpu-gems` (`pipeline-perf.md` bottleneck hunting)

## Requirements
Lanes: `lead` (R1, R6), `gpu` (R4), `test` (R2, R3, R5), each render lane fixes its own regressions.

- [ ] R1 [lead]: Owner confirms or replaces the A3 reference devices. Each gets a named profile in `tools/bench.mjs` (expected tier, output resolution, target ms).
- [ ] R2 [test]: `pnpm bench all` runs every benchmark scene and writes one `bench/report.json` with per-pass medians/p95 vs. the architecture §5 budget table, per device.
- [ ] R3 [test]: Budget gate: `pnpm bench all --gate` fails if any pass is > 10% over budget or the frame is > 8.33 ms on a 120-fps device.
- [ ] R4 [gpu]: Driver-quirk registry: `gpu/quirks.ts` keyed by adapter vendor/architecture, each quirk with a description, a repro scene and the workaround define. Lessons from Tiny Glade §11 (iGPU OOM, missing 64-bit ints, TDRs from heavy one-off passes) are checked on matching devices.
- [ ] R5 [test]: Soak test: 30 minutes of an automated camera path and random scene edits. No VRAM growth beyond 5%, no device loss, no frame over 33 ms after warm-up.
- [ ] R6 [lead]: Final size audit: `pnpm size` within budget. Remove any module, define or option no scene uses (ponytail audit).

## Verification (built right)
- [ ] V1: `pnpm bench all --gate` green on Desktop-mid and Apple, report attached to the Log.
- [ ] V2: On Laptop-iGPU and Phone, the report shows the display refresh hit with dynamic resolution and no frame below 60 fps in p95.
- [ ] V3: `pnpm test:gpu` and `pnpm test:gpu --caps=min` green for every scene.
- [ ] V4: Soak test passes on two devices.

## Validation (built the right thing)
- [ ] VA1: Owner builds a tiny diorama toy (place walls, lanterns, a pond) on top of the public API in one sitting and judges the foundation effortless to build on.
- [ ] VA2: Owner plays it on a phone and a desktop and finds both smooth.

## Log
- 2026-12-16: Record created.
