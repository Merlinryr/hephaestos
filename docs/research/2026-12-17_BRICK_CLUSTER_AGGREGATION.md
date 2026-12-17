# 2026-12-17 · Brick cluster culling and distant wall aggregation

[Atlas](README.md) · [M06](../milestones/M06_GPU_DRIVEN_GEOMETRY.md) V4 · branch `feat/m6-gpu-driven-geometry` at 50c010a, uncommitted packed-rank change in `shaders/geometry/compact.wgsl`

## Question
`pnpm bench bricks-1m` misses V4 (culling + HZB ≤ 0.3 ms, G-buffer ≤ 1.4 ms, Desktop-mid, 1080p). At the default orbit camera (230 m), 976k of 1.13M bricks pass frustum and HZB, and almost all of them use the 6-triangle analytic proxy. Hypothesis: per-instance work cannot meet V4 at this instance count. Testing clusters (one per wall segment or grid cell) before their bricks, and drawing one merged slab for a far cluster in place of its bricks, brings both metrics under budget with no visible change at proxy distance. Stopping rule: drop the idea if cluster culling plus aggregates cost more than the packed-rank baseline on the moving path, or if they add any CPU draws per frame.

## Prior work
- Tiny Glade GPC 2024 talk via the [teardown note](2026-12-16_TINY_GLADE_RENDERER.md) §3: per-brick GPU culling with analytic far boxes. Its timing claims rely on a secondary walkthrough.
- Nanite, Karis et al., SIGGRAPH 2021 Advances ([course](https://advances.realtimerendering.com/s2021/index.html)): hierarchical cluster culling and LOD selection. Accessed 2026-12-17. Prior work only. We reuse no code.
- GPU Gems 2 ch. 6 (hardware occlusion queries) and ch. 36 (stream reduction), via the `gpu-gems` skill: test bounding volumes in a hierarchy before their contents, and compact with one atomic per group.
- Closest simpler alternative: per-mesh LODs that switch to an empty LOD beyond a distance, plus one slab instance per wall with a complementary threshold. The cull still reads every brick, so this fixes the G-buffer cost but not the culling cost.

## Measurements (local, dev GPU: NVIDIA Lovelace, Chromium 156 headless, D3D12, `--enable-webgpu-developer-features`, 1920 × 1080)
Per-pass timestamps from a scratch harness, medians of 64 frames. The still case uses the scene camera. The moving case orbits the yaw by 0.02 rad per frame and closes the distance from 230 m to 92 m.

| Variant | Compaction (both passes) | HZB | Draws | Geometry span | Drawn / live | Notes |
|---|---|---|---|---|---|---|
| Baseline 50c010a, still | 0.941 | 0.058 | 2.043 | 3.112 | 976,382 / 1,127,221 | 976,381 on the proxy LOD, ~5.86M triangles |
| Baseline, moving | 0.934 | 0.069 | 2.251 | 3.347 | 585,739 | 538,120 proxies, 589,100 culled |
| Split dispatches, still | count 0.246, scan 0.011 ×2, scatter 0.201 / 0.017, cull 0.444 | | | | | |
| Packed rank (kept), still | 0.758 | 0.059 | 2.088 | 3.057 | same | scatter no longer reads the instance |
| Packed rank, moving | 0.762 | 0.069 | 2.242 | 3.284 | same | |
| Cull corners as centre ± clip half-axes | 0.766 | | | | | no gain: the cull is memory-bound. Dropped |
| Proxy draws at 960 × 540 / 480 × 270 | | | 1.656 / 1.702 | | | ~1.65 ms is independent of resolution |
| Proxy cut to 2 triangles (probe only) | | | 1.335 | | | cost ≈ 0.97 ms per-instance + 0.18 ms per triangle per instance |
| Proxies batched 1 / 8 / 32 per draw instance, non-indexed | | | 2.25 / 2.67 / 2.61 | | | worse than indexed instancing. Dropped |

Reading:
- The draws are bound by geometry throughput, not by pixels. Without changing the brick count, no proxy shape or packing reaches 1.4 ms. Six triangles per brick for 976k bricks cost ~2 ms.
- The cull pass reads 64 B per instance and takes 0.44 ms. A per-instance pass that reads only 4 B (scatter of the late pass, every rank NONE) takes 0.017 ms. A cluster test that lets far and culled bricks read only a 4 B cluster index would put culling near that floor.
- Not measured: an end-to-end cluster prototype. It needs the inputs listed under Design, and a partial build would only measure the stand-ins.

## Design (proposed, not built)
- **Clusters.** One per straight wall segment from `procgen_bricks` (R10), split into height bands so a cluster is ≤ 4 m. The 1M village has 144 walls and 720 segments. Geometry owns a `clusters` storage buffer with a world AABB, a slab mesh id and `firstMember`/`count`. A per-instance-slot `cluster` u32 (`NONE` for non-bricks) lives beside `visible`.
- **Status.** One explicit value per cluster, written by a new `cluster` dispatch before `cull` in `geometry.late` and read by `count` next frame: `culled` (frustum or HZB), `far` (projected size below the switch threshold), `near`. A `far` or `culled` cluster's bricks write `visible = 0` after reading only `cluster[i]`. A `near` cluster runs today's per-brick test.
- **Aggregate.** A `far` cluster draws its slab. The slab is a greedy merge of the segment's courses in wall-local space, with the openings cut out, flat-shaded with the dominant brick material. The slab is inset by the mortar depth so it hides behind bricks where both draw. Switch distances overlap: bricks drop at D + R (R is the cluster radius), and the slab appears at D, so the transition never leaves holes. The slab is an ordinary arena mesh with one instance, so the slot count stays bounded: CPU draws stay constant (V3).
- **Invalidation.** Editing, despawning or reusing a slot of any member must mark its cluster `near` permanently until it is rebuilt. That requires a change notification from `scene/` (M03 owns the dirty propagation). Validating each brick against `InstanceGpu.id` instead reads 16 B per instance and gives back half of the saving.
- **Fallback.** Scenes without clusters keep the current path unchanged. `--caps=min` needs no new feature.
- **Expected bottleneck.** In the still view, about 720 slabs plus the ground. Pixel cost then dominates, since 0.4 ms of the current draw scales with resolution.

## Ownership and contracts
- `crates/` (R10): emit segment and course metadata, or slab outlines, with each `Brick` batch.
- `scene/` (M03): an edit event or dirty list per instance slot. `render/geometry/bricks.ts` would record cluster membership at spawn.
- `render/geometry/`: the `cluster` dispatch, slab draws, the `__heph` toggle `geometry.clusters`, a profiler budget row, and a `bricks-1m-golden` comparison of slab vs bricks at the switch distance.

## Decision
Iterate in the next sprint. Keep the packed rank, which costs −0.18 ms with no format change. Drop proxy batching and the clip-space corner rewrite. Building clusters needs the R10 and M03 contracts above first. Revisit if M25 asset residency introduces its own spatial cells, in which case clusters should reuse them. Owner review is pending.
