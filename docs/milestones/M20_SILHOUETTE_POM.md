# M20: Silhouette parallax occlusion mapping

**State:** Planned
**Goal:** Compare real brickwork, ordinary parallax and silhouette-aware height tracing at equal projected size.

## Relations
- Depends on: [M07](M07_DEFERRED_SHADING.md), [M15](M15_EXPERIMENT_LAB.md)
- Enables: M06 representation study, future continuous detail
- References: [Research atlas](../research/README.md), [acceptance](../ACCEPTANCE.md), [workflow](../WORKFLOW.md)

## Requirements
- [ ] R1 [exp-silpom]: Build a matched wall fixture with beveled geometry, normal mapping, POM and a conservative shell enclosing the height range. Share scale, material and stable identity.
- [ ] R2 [exp-silpom]: Trace bounded steps with grazing-angle adaptation and refinement. Clip misses, reconstruct hit normals and reverse-Z depth. Track UV seams and motion of the hit point.
- [ ] R3 [exp-silpom]: Switch to normal mapping at small projected relief. Expose step count, hit depth and coverage. Document shadow proxy error, then check against M08 when available.

## Verification (built right)
- [ ] V1: Orbit at 0°, 45°, 75° and 85° from the normal. Compare silhouette XOR area divided by reference coverage against real geometry. Proposed maximum 2% at the chosen switch distance.
- [ ] V2: Test foreground intersections, camera cuts and jitter. No writes outside shell coverage, NaNs or reversed depth ordering. Compare motion-compensated transition error to the mesh baseline.
- [ ] V3: Measure shaded pixels, GPU p95, memory and triangles on desktop and phone. Publish the distance range where it beats meshes and the quality gain over plain POM.

## Validation (built the right thing)
- [ ] VA1: Review a slow grazing pan across the Cottage wall. Reject visible floating edges or sparkling seams.

## Log
- 2026-12-17 · Proposed lab experiment. Record a baseline and stopping rule before implementation.
