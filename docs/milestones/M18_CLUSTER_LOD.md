# M18: Dynamic cluster LOD

**State:** Planned
**Goal:** Crack-free, per-cluster dynamic LOD for dense authored meshes (Nanite-style cluster hierarchy) on WebGPU without mesh shaders, so triangle cost follows screen size instead of asset size.

## Relations
- Depends on: [M03](M03_RUST_CORE.md) (mesh processing), [M06](M06_GPU_DRIVEN_GEOMETRY.md) (culling, HZB, indirect), [M15](M15_EXPERIMENT_LAB.md)
- Enables: none (shares its cluster culling with [M17](M17_OCTAHEDRAL_IMPOSTORS.md) as the far end)
- Sources: Brian Karis, *Nanite: A Deep Dive*, SIGGRAPH 2021 Advances; [meshoptimizer](https://github.com/zeux/meshoptimizer) (clusterizer, simplifier). Tiny Glade note §3 explains why it skipped clusters (one brick ≈ one cluster); this milestone targets authored high-poly assets instead
- Skills: `gpu-gems` (`geometry-nature.md`, `pipeline-perf.md`, `gpgpu.md` compaction); offline bakes may use the `graphics-mega-baker` MCP (`meshlets`, `lods`)

## Requirements
Lanes: `exp-cluster-lod` (R1, R4–R9), `rust` (R2, R3), `test` (R10).

- [ ] R1 [exp-cluster-lod]: Spike first: the build pipeline runs offline (native Rust or meshoptimizer via the MCP) or in wasm. Record build time, wasm size and licence for each option in the research note, then pick one. Runtime building matters only for procedural content.
- [ ] R2 [rust]: Cluster builder: clusters of ≤ 128 triangles / ≤ 64 vertices, each with bounds sphere, normal cone and parent/child error. Hierarchy built by grouping adjacent clusters, simplifying the group with locked borders, and re-splitting (DAG), as in Nanite.
- [ ] R3 [rust]: Binary cluster format (pages of clusters, defined in `schema/layouts.json`) that loads straight into the M06 mesh arena.
- [ ] R4 [exp-cluster-lod]: LOD cut in compute: a cluster is drawn when its own projected error is ≤ 1 px and its parent's is > 1 px. Crack-free by construction (same rule on both sides of a group border).
- [ ] R5 [exp-cluster-lod]: Cluster culling in compute: frustum, normal-cone backface, and the M06 two-pass HZB, appending visible cluster ids through an atomic counter.
- [ ] R6 [exp-cluster-lod]: Drawing without mesh shaders: one indirect draw of `128 × 3` vertices per visible cluster (instance = cluster), the vertex shader pulling cluster, index and vertex from storage buffers; unused triangles collapse to degenerate.
- [ ] R7 [exp-cluster-lod]: Variant `swraster`: compute rasterization of tiny clusters. WebGPU has no 64-bit atomics, so depth and cluster id cannot pack into one atomic: try a two-pass u32 depth `atomicMax` then id resolve, and record the cost honestly. Drop it if it loses to the hardware path.
- [ ] R8 [exp-cluster-lod]: Variant `streaming`: cluster pages fetched on demand with HTTP range requests by screen-size priority, with a fixed GPU page pool.
- [ ] R9 [exp-cluster-lod]: Debug view modes `clusters` (random color per cluster), `cluster-lod` (DAG level), `triangle-density`.
- [ ] R10 [test]: Scenes `cluster-statues.json` (100 copies of a 2M-triangle scan) and `cluster-crack-check.json` (wireframe over a flat-shaded mesh at LOD boundaries).

## Verification (built right)
- [ ] V1: `cargo test -p heph cluster` → every cluster within limits; for every group, simplified borders match the neighbours' locked borders exactly.
- [ ] V2: `pnpm test:gpu` `cluster-crack-check`: no background pixels show through the mesh at any of 16 camera distances.
- [ ] V3: Pixel error: the dynamic-LOD capture vs. the full-resolution mesh capture within the default golden match.
- [ ] V4: `pnpm bench cluster-statues` (Desktop-mid budget, dev profile): visible triangles stay ≤ ~2× render pixels; cull + draw ≤ 1.5 ms at 1080p.

## Validation (built the right thing)
- [ ] VA1: Owner drops in a high-poly scan with no manual LODs and sees it hold frame rate from close-up to far away, with no visible LOD pops.

## Log
- 2026-12-16: Record created.
