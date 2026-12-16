# M03: Rust data core

**State:** Planned
**Goal:** A small Rust/wasm core that owns scene data as SoA tables in linear memory. TS reads and uploads it with no copy, and heavy jobs run off the main thread.

## Relations
- Depends on: [M01](M01_FOUNDATIONS.md)
- Enables: [M05](M05_DEBUG_TOOLKIT.md), [M06](M06_GPU_DRIVEN_GEOMETRY.md), [M09](M09_GLOBAL_ILLUMINATION.md)
- Decisions: architecture D1, D3, D4, D5. Tiny Glade note §1 (Rust for determinism and undo/redo)

## Requirements
Lanes: `rust` (crate), `core` (TS side). Runs in parallel with [M02](M02_GPU_CORE.md).

- [ ] R1 [rust]: `mem.rs`: a bump arena for frame-scoped scratch plus a size-class allocator behind `heph_alloc`/`heph_free`. No `std::fmt` in release paths (size budget).
- [ ] R2 [rust]: `scene.rs`: SoA tables with fixed capacity chosen at init (`heph_scene_init(capacity)`). Columns: local `Transform`, world `InstanceGpu`, parent handle, mesh, material, flags, generation. Generational `u32` handles (24-bit index, 8-bit generation). Free list. `heph_scene_spawn`, `heph_scene_despawn`, `heph_scene_set_*`.
- [ ] R3 [rust]: Dirty tracking. A per-frame dirty-range list (start, count) over `InstanceGpu`, exported as a pointer + length. TS uploads only these ranges.
- [ ] R4 [rust]: Transform hierarchy update in one pass over a parent-before-child ordering. Writes world `InstanceGpu` (3×4 matrix) directly in the layout the GPU reads.
- [ ] R5 [rust]: `math.rs`: vec3, quat and affine3 in `f32`, deterministic (no fused-multiply-add reliance; same results on all targets).
- [ ] R6 [rust]: Seeded RNG (PCG32) per scene. Same seed gives the same procedural output bit for bit.
- [ ] R7 [rust]: Undo/redo command log. Each scene edit is a small command record (op, handle, before, after) in a ring buffer. `heph_undo()` / `heph_redo()`. This is the basis for Tiny-Glade-style building games.
- [ ] R8 [core]: `scene/` TS API: `Scene.spawn(desc)`, `despawn`, `setTransform`, `get(handle)`, `query(flags)`. These are thin wrappers over the exports with typed views from `layout.gen.ts`. No TS-side copy of the data.
- [ ] R9 [core]: `wasm/jobs.ts`: a worker pool (size = `hardwareConcurrency - 1`, max 4), each with its own wasm instance. Jobs take and return `ArrayBuffer`s by transfer. No SharedArrayBuffer is required, so it also works without cross-origin isolation.
- [ ] R10 [rust]: Spike only: build `obvhs` for `wasm32-unknown-unknown` with parallelism off. Record wasm size and build time for 100k triangles in the Log. M09 decides on it from this result.

## Verification (built right)
- [ ] V1: `cargo test -p heph` → handle reuse bumps the generation; a stale handle is rejected; hierarchy update matches a reference implementation on 10k random nodes.
- [ ] V2: Vitest: spawn 100k instances from TS, update 1k, then the dirty ranges cover exactly those 1k.
- [ ] V3: Vitest: views stay valid after a forced `memory.grow` (`mem()` re-acquires them).
- [ ] V4: Determinism: the same seed and command sequence produce a byte-identical `InstanceGpu` table in two runs, and in a worker vs the main thread.
- [ ] V5: Undo 1,000 random edits, then redo them → table equals the post-edit snapshot.
- [ ] V6: Bench: hierarchy update of 1M flat instances ≤ 4 ms (Desktop-mid budget, Vitest bench in Node as a proxy, logged).
- [ ] V7: `pnpm size` → wasm ≤ 60 KB gz without obvhs.

## Validation (built the right thing)
- [ ] VA1: Owner reviews the TS `Scene` API and finds it obvious enough to build a small toy without reading Rust.
- [ ] VA2: The obvhs spike result gives M09 a clear yes or no.

## Log
- 2026-12-16: Record created.
