# M03: Scene core and Rust job library

**State:** Planned
**Goal:** A TypeScript scene store that gameplay code edits directly, and a Rust/wasm job library that runs heavy CPU work in workers with plain buffers in and out.

## Relations
- Depends on: [M01](M01_FOUNDATIONS.md)
- Enables: [M05](M05_DEBUG_TOOLKIT.md), [M06](M06_GPU_DRIVEN_GEOMETRY.md), [M09](M09_GLOBAL_ILLUMINATION.md), [M18](M18_CLUSTER_LOD.md)
- Decisions: architecture D1, D3, D4, D5. Tiny Glade note §1 (Rust for deterministic procedural generation)

## Requirements
Lanes: `core` (R1–R6), `rust` (R7–R10). Runs in parallel with [M02](M02_GPU_CORE.md).

- [ ] R1 [core]: `scene/store.ts`: SoA tables in TS typed arrays with fixed capacity chosen at init and doubled on demand. Columns: local `Transform`, world `InstanceGpu`, parent handle, mesh, material, flags, generation. Offsets and strides come from `layout.gen.ts`.
- [ ] R2 [core]: Generational `u32` handles (24-bit index, 8-bit generation) with a free list. `Scene.spawn(desc)`, `despawn`, `setTransform`, `get(handle)`, `query(flags)`. A stale handle throws in dev and is ignored in production.
- [ ] R3 [core]: Dirty ranges over `InstanceGpu` (merged start/count list). The GPU upload sends only these, with `queue.writeBuffer` straight from the typed array.
- [ ] R4 [core]: Transform hierarchy update in one pass over a parent-before-child order, writing world `InstanceGpu` (3×4 matrix) in the layout the GPU reads.
- [ ] R5 [core]: Undo/redo command log: each edit is a small record (op, handle, before, after) in a ring buffer. `scene.undo()` / `scene.redo()`.
- [ ] R6 [core]: `wasm/jobs.ts`: a worker pool (`hardwareConcurrency - 1`, max 4), each with its own wasm instance. `jobs.run(name, input: ArrayBuffer) -> Promise<ArrayBuffer>`, with buffers passed by transfer. No SharedArrayBuffer and no wasm-memory views on the main thread.
- [ ] R7 [rust]: Job ABI: each job is one export `job_<name>(in_ptr, in_len) -> out_ptr` with the output length behind `out_ptr`, plus `heph_alloc` / `heph_free`. Input and output structs come from `schema/layouts.json`. The worker-side glue is under 80 lines of TS.
- [ ] R8 [rust]: Seeded PCG32 and deterministic f32 math (no reliance on fused multiply-add), so the same input gives bit-identical output in any worker.
- [ ] R9 [rust]: First job `procgen_bricks` (stub returning a fixed brick list) to prove the path end to end. M06 R10 fills it in.
- [ ] R10 [rust]: Spike only: build `obvhs` for `wasm32-unknown-unknown` with parallelism off. Record wasm size and build time for 100k triangles in the Log. M09 decides on it from this result.

Rust gets only jobs that measurably beat TS (BVH, cluster LOD, mesh processing, procgen). Moving anything else to Rust needs a benchmark in the Log.

## Verification (built right)
- [ ] V1: Vitest: handle reuse bumps the generation; a stale handle is rejected; hierarchy update matches a reference implementation on 10k random nodes.
- [ ] V2: Vitest: spawn 100k instances, update 1k, then the dirty ranges cover exactly those 1k.
- [ ] V3: Vitest: undo 1,000 random edits, then redo them → tables equal the post-edit snapshot.
- [ ] V4: `cargo test -p heph` plus a Vitest round trip: `procgen_bricks` with the same seed returns byte-identical output twice and across two workers.
- [ ] V5: Bench: hierarchy update of 100k instances with 1k dirty ≤ 0.5 ms; 1M flat instances full update ≤ 6 ms (Vitest bench, logged).
- [ ] V6: `pnpm size` → wasm ≤ 60 KB gz without obvhs.

## Validation (built the right thing)
- [ ] VA1: Owner builds a small toy with the TS `Scene` API without touching Rust.
- [ ] VA2: The obvhs spike result gives M09 a clear yes or no.

## Log
- 2026-12-16: Record created.
- 2026-12-16: Scene store moved from wasm memory to TS; Rust narrowed to a worker job library.
