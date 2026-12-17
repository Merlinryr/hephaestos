# M06: GPU-driven geometry

**State:** In progress
**Goal:** Draw 1M brick-class instances with a fixed, small number of CPU calls through compute culling, two-pass HZB occlusion and indirect draws, as in Tiny Glade's "Nein-ite".

## Relations
- Depends on: [M03](M03_RUST_CORE.md), [M04](M04_FRAME_GRAPH.md)
- Enables: [M07](M07_DEFERRED_SHADING.md), [M10](M10_FOLIAGE.md)
- Sources: [Tiny Glade note](../research/2026-12-16_TINY_GLADE_RENDERER.md) §3, §12, §13. Architecture §6 rows 1–4
- Skills: `gpu-gems` (`references/geometry-nature.md` occlusion culling, instancing)

## Requirements
Lanes: `geo` (R1–R9, R12, R13), `rust` (R10), `test` (R11). Runs in parallel with [M05](M05_DEBUG_TOOLKIT.md).

- [x] R1 [geo]: Mesh arena: one vertex buffer (position `f32x3`, octahedral normal `snorm16x2`, uv `f16x2`: glTF uvs tile outside 0–1) and one index buffer (`u32`) on `GrowBuffer`s. Both also have `STORAGE` usage (M05 wireframe pulls indices and positions, M09 proxies). A mesh is `{ baseVertex, firstIndex, indexCount }` per LOD. A LOD switch is an index bump (§3).
- [ ] R2 [geo]: Minimal `.glb` import: static meshes, positions/normals/uvs/indices, `KHR_mesh_quantization` accepted. Materials map to the M07 material ids by name. No animation, no other extensions.
- [x] R3 [geo]: Per-mesh bounds (sphere + AABB) and LOD thresholds by projected sphere size: the sphere's projected diameter as a fraction of viewport height (independent of render scale), LOD k + 1 below threshold k. Mesh table in a storage buffer, defined in `schema/layouts.json`: `MeshGpu`, one 96 B row per mesh with up to 4 LODs (`firstIndex`, `indexCount`, `lodSize` as 4-lane vectors).
- [ ] R4 [geo]: Culling compute pass 1: draw last frame's visible set (stable instance ids) to depth. Build the HZB (`r32float` mip chain, min-reduction: with reverse-Z the farthest depth is the smallest) with a single-dispatch downsampler where limits allow, multi-dispatch otherwise.
- [ ] R5 [geo]: Culling compute pass 2: frustum + HZB test of every instance, and its LOD from the R3 thresholds. Newly visible instances are appended through an atomic counter and drawn. Visible flags are written for next frame (§3 steps 1–3).
- [ ] R6 [geo]: Indirect draws: compute writes `instanceCount` for each (material, mesh, LOD) slot. The CPU issues one `drawIndexedIndirect` per slot (no draw count in WebGPU). With `indirect-first-instance`, use `firstInstance`; without, a per-draw base offset via a dynamic-offset uniform at group 3. Both paths tested.
- [ ] R7 [geo]: Far LOD: an inverted camera-facing 6-triangle box. The fragment shader does an analytic ray vs. chamfered box and writes `frag_depth` (§3). Only in the far band, to limit the early-Z loss.
- [ ] R8 [geo]: Render bundles for the indirect draw list. Rebuilt only when the slot list changes.
- [ ] R9 [geo]: Debug hooks: view modes `lod` and `hzb-mip`, GPU debug-draw of culled bounds (M05 R5), counters (total, frustum-culled, occlusion-culled, drawn) in `__heph.stats()`. A compute pass converts the indexed indirect args to non-indexed ones for the M05 wireframe (moved from M05 R8).
- [x] R10 [rust]: Procedural brick-wall generator: walls along a polyline with openings, one instance per brick, jittered by seed. This produces the benchmark content (Tiny Glade note §1, §3). Job `procgen_bricks`: input `WallIn` + `WallPoint`s + `Opening`s (one wall per call), output `Brick`s with a variant (full or half brick, as two arena meshes) and a uniform scale. Running bond; the pitch only stretches, so at jitter 0 no two bricks overlap. Corners: a segment runs half a thickness past its end and the next starts half a thickness in, exact at right angles (other angles overlap on the inside). A segment shorter than one pitch after that is invalid input.
- [x] R11 [test]: Bench scenes `bricks-1m.json` (village, ~1M bricks, 6 materials) and `bricks-occlusion.json` (a big wall hiding 200k bricks), plus `-golden` variants ≤ 20k instances for SwiftShader goldens.
- [ ] R12 [geo]: G-buffer output. The geometry pass writes the M07 R1 layout from the start; the layout is frozen as `GBUFFER` in `gpu/conventions.ts` (M07 R1, done). M05's `normals` and `depth` views read it until M07 lands.
- [ ] R13 [geo]: Multi-view culling: cull and draw take N views (main camera + up to 4 shadow cascades), each with its own indirect slot range. HZB only for the main view; others frustum-only. M08 uses this without editing `render/geometry/`.

## Verification (built right)
- [ ] V1: `pnpm test:gpu` goldens: `bricks-occlusion-golden` with and without `--caps=min` match each other and the reference.
- [ ] V2: In `bricks-occlusion`, `stats().drawn` < 5% of instances behind the wall. Turning the camera 180° and back shows no popping in the 2-frame capture diff.
- [ ] V3: CPU draw calls per frame are constant as instances go 10k → 1M (`stats().cpuDrawCalls`).
- [ ] V4: `pnpm bench bricks-1m` (Desktop-mid budget, dev profile, 1080p): culling + HZB ≤ 0.3 ms, G-buffer ≤ 1.4 ms, main-thread CPU ≤ 1 ms.
- [ ] V5: Far-LOD golden: the bevel highlight of an analytic box at 200 m matches the full mesh within tolerance.
- [ ] V6: A `.glb` from `tests/assets/` imports and renders, matching golden.

## Validation (built the right thing)
- [ ] VA1: Owner flies through `bricks-1m` on Desktop-mid and Apple and sees no popping or flicker at 120 fps.
- [ ] VA2: Owner checks with the overlay that culling numbers make sense while moving.

## Log
- 2026-12-16: Record created.
- 2026-12-17: R1 done. `render/geometry/arena.ts`: `createMeshArena` takes glTF-shaped arrays (positions, normals, optional uvs, local indices per LOD) and packs 20 B vertices. `SceneGpu.meshes` owns it, restored and synced with the instance table; CPU copies stay, so a device loss re-uploads the same ids.
  - Mesh table: `MeshGpu` in `schema/layouts.json` (`baseVertex`, `vertexCount`, LOD 0 `firstIndex`/`indexCount`), indexed by `InstanceGpu.mesh`. Row 0 is zeros. R3 extends it with bounds and LOD thresholds.
  - The M05 primitives are now the arena's first meshes (`addPrimitives`, ids still `MESH`). Solids and pick draw once per mesh over every slot and clip by vertex range (`vertex_index` includes `baseVertex`), replacing the per-vertex mesh id. Wireframe stays one draw over the whole index buffer and clips by LOD 0 index range.
  - Tests: arena offsets for two meshes and two LODs, 20 B packing, octahedral round-trip on the axes and a lower-hemisphere diagonal. `test:debug` adds a mesh at runtime through `__heph.scene.addMesh`/`spawn` (new), picks it, loses the device and picks it again. `pnpm check`, `size` and all 11 goldens pass (unchanged references, 0.000%), also with `--lose` and `--caps=min`.
  - LODs above 0 are stored but not drawn yet: R3 puts them in the table, R6 draws them.
- 2026-12-17: R3 done. `MeshGpu` is one row per mesh: `sphere` (AABB center, farthest-vertex radius), `aabbMin`/`aabbMax` in mesh space, then `firstIndex`, `indexCount` and `lodSize` as 4-lane vectors (`MAX_LODS` = 4).
  - Unused slots repeat the last LOD's range with size 0, so a selector that counts `size < lodSize[k]` always lands on a valid range.
  - `MeshData.lodSizes` is required with more than one LOD and must be positive and decreasing. There is no automatic heuristic.
  - Selecting a LOD is part of R5, its first caller. Wireframe reads LOD 0 as `.x`.
  - Tests: box bounds (radius √3/2), a two-LOD row with repeated slots, and LOD validation. `pnpm check`, `test:debug`, `size` and the 11 goldens pass, also with `--lose` and `--caps=min`.
- 2026-12-17: R10 done. `crates/heph/src/procgen/mod.rs` replaces the M03 stub; wasm ABI `VERSION` 2.
  - Input: `WallIn` (pitch with mortar, seed, height, jitter 0–1, material count), then the polyline in xz and the openings (along-wall distance, height). `job_items` reads the trailing arrays with checked bounds. Invalid input, or more than 2^20 bricks a call, returns null instead of truncating.
  - Layout: rows of the pitch height; a segment stretches the pitch (never squeezes it) to fit whole bricks. Odd rows start and end with half bricks. A brick is dropped when its box overlaps an opening, so opening edges are toothed. Jitter moves along and across the wall, turns, and only shrinks; it can make neighbours touch, but jittered faces are never coplanar. Material is `rng % materials`. `Brick` has an explicit `pad` so the output bytes are deterministic.
  - TS (`render/geometry/bricks.ts`): `wallInput` packs the input, `brickMeshes` adds the full and half meshes of a pitch (less a 1 cm joint), `spawnBricks` makes one root instance per brick. The playground runs a scene's `procgen` entries in workers at load. Until M07, a palette of 6 packed colours stands in for materials.
  - Mesh names now live in the arena (`add(mesh, name)`, `names`), replacing the fixed `MESH` ids. Scene JSON and saves resolve through it, so any mesh can be added in any order. The shape builders moved to `render/geometry/shapes.ts` (`box(size)`, `sphere`, `plane`).
  - Cost: 1M bricks take 36 ms in the job and 1.6 s to spawn (Node 26). Spawning, with its undo history, is the load-time bottleneck.
  - Tests: Rust (running-bond counts, openings, segment containment and yaw, no overlap at jitter 0 around a right-angle corner and on a 1.15 m leg, determinism, malformed input), wasm end to end (two instances, rejection including a span that overflows the 32-bit brick count) and spawn orientation. `bricks-wall` scene checked by headless captures (not kept); no golden covers bricks until R11. `pnpm check`, `test:debug`, `size` and the 11 goldens pass, also with `--lose` and `--caps=min`.
- 2026-12-17: R11 done. `tools/gen-bricks.mjs` writes the four scenes (rerun it to retune; the JSON is its output). Bricks use the job's default of 6 materials.
  - `bricks-1m`: a 12 × 12 village of houses 10–13 × 8–10 m, 6 or 9 m tall, with a door and windows on every 3 m floor. 1,127,221 instances. A house is one closed polyline from the middle of its front side, so the closing joint is straight. It loads in ~3.7 s on the dev machine. `debug.solids` takes 134 ms of GPU time per frame, because every slot draws every mesh, until R4–R6.
  - `bricks-occlusion`: a 60 × 12 m wall at z = 0 hiding 25 walls 50 × 5 m behind it. 223,590 instances (with the ground and the mortar plane), 200,548 of them hidden. Fly camera at eye height, 14 m in front. The brick meshes leave open 1 cm joints, so a mortar plane inside the occluder makes it watertight, for the HZB and for V2.
  - `-golden` variants: 4,711 and 3,898 instances. "≤ 20k" is only a ceiling: on SwiftShader the per-slot solids draw makes `--lose` slow. `requestAdapter` waits for the destroyed device's queued frames, ~6 s at 19k instances against the 2 s gate. At this size recovery takes 1.0–1.25 s. The references are `debug.solids` renders; R4–R6 must match them.
  - The playground now imports scene JSON lazily, so the 214 KB village loads only when it is opened.
  - `pnpm check`, `test:debug`, `size` and the 13 goldens pass, also with `--lose` and `--caps=min`.
