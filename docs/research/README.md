# Rendering research atlas

Reviewed 2026-12-17 · [Roadmap](../ROADMAP.md) · [Architecture](2026-12-16_HEPHAESTOS_ARCHITECTURE.md) · [Experiment template](TEMPLATE.md) · [Acceptance](../ACCEPTANCE.md)

Use this as a selective reading list and an experiment queue. A publication establishes prior work. A proposed WebGPU adaptation is a hypothesis until a local report demonstrates quality, cost and portability. No claim of novelty follows from combining techniques.

## Reference boundary

- [Tiny Glade teardown](2026-12-16_TINY_GLADE_RENDERER.md) preserves provenance and uncertainty. Its GPC 2024 timing notes rely on a secondary walkthrough. Check the [original talk](https://www.youtube.com/watch?v=jusWW2pPnA0) before attributing exact algorithms or timings. Native costs do not transfer directly to WebGPU.
- [Nintendo's 2026 presentation](https://www.nintendo.com/us/whatsnew/the-legend-of-zelda-40th-anniversary-celebration-revealed-in-new-nintendo-direct-presentation/) is an art reference. Compare our own scenes at thumbnail scale, in motion and at dawn, noon and dusk. Judge focal contrast, shape separation, color continuity, material readability and atmosphere. Record which details must survive the low preset.
- [WebGPU](https://www.w3.org/TR/webgpu/) and [WGSL](https://www.w3.org/TR/WGSL/) define the programming model. Verify the adapter, requested device features, limits and shader validation separately. A published spec or vendor demo alone is insufficient proof of browser support.

## Techniques worth reproducing

[Window edges and temporal stability](2026-12-17_TEMPORAL_STABILITY.md) records the M07 cottage replay, its limitations and the evidence for each art reference.

| Domain and prior work | Cheapest baseline | Hephaestos experiment and rejection signal |
|---|---|---|
| M06/M18 · [Nanite, SIGGRAPH 2021](https://advances.realtimerendering.com/s2021/index.html) | Per-mesh LOD, merged distant walls | Hierarchical cluster selection with bounded indirect slots. Reject cracks, CPU draw growth or higher total cost at equal projected error. |
| M20 · [Silhouette POM, CryEngine](https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/1048726) | Normal mapping, ordinary POM and real beveled bricks | Conservative shell and height tracing. Inspect grazing angles, missing pixels, depth, shadows and temporal motion. |
| M17 · [Ryan Brucks, Octahedral Impostors](https://shaderbits.com/blog/octahedral-impostors/) | Lowest mesh LOD and one billboard | Compare one vs three views and depth correction. Include overdraw, bake stalls, texture traffic and resident atlas bytes. |
| M09 · [Dynamic Diffuse GI](https://research.nvidia.com/publication/2019-05_dynamic-diffuse-global-illumination-ray-traced-irradiance-fields) | GTAO + sky, then SSGI | Compare probe caching with software BVH misses. Remove a sunlit wall and measure leak area, convergence and upload cost. |
| M09/M07 · [Spatiotemporal Variance-Guided Filtering](https://research.nvidia.com/sites/default/files/pubs/2017-07_Spatiotemporal-Variance-Guided-Filtering%3A/svgf_preprint.pdf) | Reprojection and clamping | Add moments and edge-aware filtering. Separate ghost trails from residual noise and charge every history surface. |
| M13 · [MegaLights, SIGGRAPH 2025](https://advances.realtimerendering.com/s2025/content/MegaLights_Stochastic_Direct_Lighting_2025.pdf) | Cluster lists and bounded shadowed lights | Prototype fixed-budget light sampling only after measuring dense lantern scenes. Reject unstable highlights or biased darkening. |
| M22 · [GPU Gems, Fast Fluid Dynamics](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu) | Analytic pointer distortion | Fixed-grid projection, then GPU particle coupling. Measure divergence before and after projection, boundary leakage and solver bandwidth. |
| M23 · [XPBD, Macklin, Müller and Chentanez](https://matthias-research.github.io/pages/publications/XPBD.pdf) | Springs, Verlet and simple collisions | Compare compliance across step rates and solver iterations. Reject unstable pins, persistent penetrations and hidden readback stalls. |

## Recent work to investigate

The [SIGGRAPH 2026 Advances course](https://advances.realtimerendering.com/s2026/index.html) lists the following talks. These are leads from the syllabus. Review the presentation materials before adopting an algorithm. The questions below are our own.

| Talk or subject | Decision it could inform |
|---|---|
| SLIM, scaling user-generated worlds on Roblox | M06/M25. Can we replace whole distant buildings before paying per-brick culling costs? |
| Adaptive tessellation and subdivision | M18/M20. When does compute-generated detail beat height tracing under a fixed memory cap? |
| Variable Rate Ray Tracing | M09. Can a tile budget favor depth edges and newly exposed surfaces without flicker? |
| ORCA online radiance cache acceleration | M09/M19. Does a cache outperform simple progressive accumulation under edits, including training cost? |
| Smolder volumetric effects | M13/M22. Can sparse local effects share a lower-resolution atmosphere without visible seams? |
| Upgrading PSSR | M07/M19. Which disocclusion and thin-detail tests distinguish a learned method from tuned TAAU? |

## Longer horizon

1. **Continuous detail.** After M06, M17 and M20, replay the same camera through mesh, height-field, impostor and analytic bands. Keep object identity and material parameters stable. Compare with merged geometry before adding M18. Stop if transitions or atlas traffic erase the gain.
2. **Progressive lighting.** After M09 and M24, compare fixed SSGI, a cached probe grid and selective refinement. Count frames to convergence, idle submissions and time to clear stale light after edits. The [M09 world-space trial](2026-12-18_WORLD_GI.md) brings the probe and radiance cascade comparison forward into the 3D cottage. M24 still owns idle refinement.
3. **Shared simulation fields.** After M21–M23, try smoke, leaves and pointer-driven dust reading one velocity field. Extract an interface only after two consumers agree on coordinates, units and update cadence. Explore shallow water before 3D fluids.
4. **Perceptual budgets.** After M14b, compare uniform resolution scaling with prioritized updates around motion, silhouettes and interaction. Blindly compare matched-cost captures. Keep the simpler controller when preference is unclear.
5. **Art direction.** Test procedural patina, stylized foliage transmission, selective edges and palette-preserving grading on the same scenes. Review silhouettes and material identity across quality tiers. Keep controls understandable without shader edits.

## Refresh procedure

At milestone kickoff and after each SIGGRAPH, GDC or GPC cycle, check primary materials for the affected rows. Record the date, exact source and section, what was actually read, portability assumptions, licensing, open questions and a reproducible next test. Prefer papers, slides, author code and specifications. Distinguish borrowed ideas from original contributions. Link dated results here and from the milestone, including failures and revisit triggers. Supersede old conclusions explicitly. Never silently replace a measured result with a target.
