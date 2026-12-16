# M03: Scene core and Rust job library

**State:** In progress
**Goal:** A TypeScript scene store that gameplay code edits directly, and a Rust/wasm job library that runs heavy CPU work in workers with plain buffers in and out.

## Relations
- Depends on: [M01](M01_FOUNDATIONS.md)
- Enables: [M05](M05_DEBUG_TOOLKIT.md), [M06](M06_GPU_DRIVEN_GEOMETRY.md), [M09](M09_GLOBAL_ILLUMINATION.md), [M18](M18_CLUSTER_LOD.md)
- Decisions: architecture D1, D3, D4, D5. Tiny Glade note §1 (Rust for deterministic procedural generation)

## Requirements
Lanes: `core` (R1–R6), `rust` (R7–R10). Runs in parallel with [M02](M02_GPU_CORE.md).

- [x] R1 [core]: `scene/store.ts`: SoA tables in TS typed arrays with fixed capacity chosen at init and doubled on demand. Columns: local `Transform`, world `InstanceGpu`, parent handle, mesh, material, flags, generation. Offsets and strides come from `layout.gen.ts`.
- [x] R2 [core]: Generational `u32` handles (24-bit index, 8-bit generation) with a free list. `Scene.spawn(desc)`, `despawn`, `setTransform`, `get(handle)`, `query(flags)`. A stale handle throws in dev and is ignored in production.
- [x] R3 [core]: Dirty ranges over `InstanceGpu` (merged start/count list). The GPU upload sends only these, with `queue.writeBuffer` straight from the typed array.
- [x] R4 [core]: Transform hierarchy update in one pass over a parent-before-child order, writing world `InstanceGpu` (3×4 matrix) in the layout the GPU reads.
- [x] R5 [core]: Undo/redo command log: each edit is a small record (op, handle, before, after) in a ring buffer. `scene.undo()` / `scene.redo()`.
- [x] R6 [core]: `wasm/jobs.ts`: a worker pool (`hardwareConcurrency - 1`, max 4), each with its own wasm instance. `jobs.run(name, input: ArrayBuffer) -> Promise<ArrayBuffer>`, with buffers passed by transfer. No SharedArrayBuffer and no wasm-memory views on the main thread.
- [x] R7 [rust]: Job ABI: each job is one export `job_<name>(in_ptr, in_len) -> out_ptr` with the output length behind `out_ptr`, plus `heph_alloc` / `heph_free`. Input and output structs come from `schema/layouts.json`. The worker-side glue is under 80 lines of TS.
- [x] R8 [rust]: Seeded PCG32 and deterministic f32 math (no reliance on fused multiply-add), so the same input gives bit-identical output in any worker.
- [x] R9 [rust]: First job `procgen_bricks` (stub returning a fixed brick list) to prove the path end to end. M06 R10 fills it in.
- [x] R10 [rust]: Spike only: build `obvhs` for `wasm32-unknown-unknown` with parallelism off. Record wasm size and build time for 100k triangles in the Log. M09 decides on it from this result.

Rust gets only jobs that measurably beat TS (BVH, cluster LOD, mesh processing, procgen). Moving anything else to Rust needs a benchmark in the Log.

## Verification (built right)
- [x] V1: Vitest: handle reuse bumps the generation; a stale handle is rejected; hierarchy update matches a reference implementation on 10k random nodes.
- [x] V2: Vitest: spawn 100k instances, update 1k, then the dirty ranges cover exactly those 1k.
- [x] V3: Vitest: undo 1,000 random edits, then redo them → tables equal the post-edit snapshot.
- [x] V4: `cargo test -p heph` plus a Vitest round trip: `procgen_bricks` with the same seed returns byte-identical output twice and across two workers.
- [ ] V5: Bench: hierarchy update of 100k instances with 1k dirty ≤ 0.5 ms; 1M flat instances full update ≤ 6 ms (Vitest bench, logged).
- [x] V6: `pnpm size` → wasm ≤ 60 KB gz without obvhs.

## Validation (built the right thing)
- [ ] VA1: Owner builds a small toy with the TS `Scene` API without touching Rust.
- [ ] VA2: The obvhs spike result gives M09 a clear yes or no.

## Log
- 2026-12-16: Record created.
- 2026-12-16: Scene store moved from wasm memory to TS; Rust narrowed to a worker job library.
- 2026-12-16: core+rust (worktree `.claude/worktrees/m3`, branch `feat/m3-rust-core`, parallel to M02). `scene/` store, handles, hierarchy, dirty ranges, undo; `wasm/` job glue (`job.ts` + `job.worker.ts`, 42 lines) and pool; Rust `Pcg32`, job ABI (`job_input`/`job_output`, 16-byte header), `job_procgen_bricks` stub. Schema gains `BricksIn`, `Brick`. `mesh`/`material`/`flags` live only in the `InstanceGpu` column (one source of truth); flags bit 0 is reserved `ALIVE`, so dead slots are also skipped on the GPU. `pnpm check` green (9 Vitest, 3 cargo tests); `pnpm size`: core 5.31 KB, wasm 6.92 KB gz (budget now 60).
- 2026-12-16: V4 half done. `cargo test` and Vitest pass on two wasm instances. Two real workers were confirmed only by hand in Chrome (byte-identical across workers, input detached by transfer); Node has no `Worker` and no Vitest browser provider is installed, so the automated "across two workers" part is open.
- 2026-12-16: V5 missed on dev (p50, `pnpm bench:cpu`): 100k with 1k dirty 0.93 ms vs 0.5; 1M flat full 32 ms vs 6. Dev `factor` is null, so the bench does not fail, but the gap is ~2× and ~5×. 1k dirty: the cost is the two O(all slots) scans (the `order` pass ~0.25 ms, the `takeDirty` byte scan ~0.1 ms) plus harness overhead, not the 1k composes; a dirty-list fast path would fix it. 1M flat: the TRS compose alone is 9–13 ms per 1M in plain Node here (~96 MB touched), so 6 ms needs either fewer full updates or a calibrated factor.
- 2026-12-16: R10 spike, obvhs 0.4.0 (MIT OR Apache-2.0), `default-features = false` (no rayon), throwaway crate outside the workspace. Builds for wasm32 but traps at runtime: its builders call `std::time::Instant::now()` unconditionally. With `Instant` stubbed in a local copy: 172 KB, 52 KB gz (`-O3`; `-Oz` same), cold build 32 s, CWBVH `fast_build` of 100k triangles ≈ 145 ms single-thread (Node 26). For M09: yes only with that patch (fork or upstream PR gating the timers behind `timeit`), and it alone nearly fills the 60 KB wasm budget, so ship it as a separate wasm.
- 2026-12-16 [lead] re-verification on a clean worktree: `pnpm check` (9 Vitest, 3 cargo) and `pnpm size` (wasm 6.92 KB gz) pass, so V1–V3 and V6 are ticked. V4: a scratch Playwright run in headless Chromium sent 3 `procgen_bricks` jobs to a 2-worker pool: byte-identical outputs, input detached by transfer. Ticked, but still no kept browser test. V5 still missed (p50 0.895 ms vs 0.5, 32.4 ms vs 6).
- 2026-12-16 re-verification on `main` (6f020af): `pnpm check` exit 0 (14 Vitest, 3 cargo), `pnpm size` wasm 6.92 KB gz. V5 still missed (`pnpm bench:cpu` p50: 100k/1k dirty 0.556 ms vs 0.5, 1M flat 20.2 ms vs 6), closer than the last run. V4 browser part not re-run. Still open: V5, VA1, VA2.
- 2026-12-17: M05 extends `Scene`: `group(fn)` and `begin()` / `end()` make one undo step out of many calls (scene loads, gizmo drags across frames); `valid(h)` never throws; `count` and `capacity` getters; `get()` returns the `world` rows. Test: `scene/group.test.ts`. Perf finding from a parallel store that was dropped: in this V8, `for…of` and `.some()` cost ~15× an indexed loop, so hot loops stay indexed.
- 2026-12-17, V5, core/rust lane, base 50c010a + uncommitted `scene/` changes. `scene.bench.ts` (100k tree 1:8, 1k stale leaves; 1M flat, all stale), Ryzen 9 8945HS, Windows 11, Node 26.7.0, CPU only. `pnpm bench:cpu` p50: 100k/1k dirty 0.753 → 0.147 ms (pass); 1M flat 24.9 → 15.8 ms (miss vs 6). Changes: `Store.pending` (`none`/`some`/`all`) with a stale list and a live `children` column; when every stale slot is a leaf, `updateWorld` composes only the list, otherwise one order scan; the full case marks the GPU range once; `takeDirty` finds ranges with native `indexOf`/`fill`. 1M floor in plain Node: TRS compose alone 8–9 ms, its 12 float stores alone ~7 ms, so JS cannot reach 6 ms here; a wasm SIMD compose would need 160 MB of copies into and out of wasm memory (~5.5 ms at the measured 64 MB memmove of 2.3 ms) unless the store columns live in wasm memory again, which reverses the earlier decision. Verdict: ungated (dev factor null), half met. `pnpm check` blocked only by other lanes' lint (`render/geometry/culling.ts`, `tools/bench.mjs`); tsc, Vitest (58), cargo tests and `pnpm size` pass. Next decision, owner: accept ~16 ms on 1M full updates, or move the columns into wasm memory.
- 2026-12-17, Sprint 1 integration, lead. On the combined tree with M06 and M14a, `pnpm check` (58 Vitest, 7 cargo tests) and `pnpm size` pass, so the earlier lint blocker is cleared. Follow-ups: the leaf-only path does not cover edits to nodes with children (one order scan remains); `scene.bench.ts` must stop scaling budgets by `factor` (M14a R3).
