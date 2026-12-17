# M17: Octahedral impostors

**State:** Planned
**Goal:** Replace distant complex meshes (trees, props, buildings) with octahedral impostors that keep correct silhouettes, lighting, depth and shadows, baked at runtime or offline, and blended into the LOD chain without popping.

## Relations
- Depends on: [M06](M06_GPU_DRIVEN_GEOMETRY.md) (LOD bands, indirect draws), [M07](M07_DEFERRED_SHADING.md) (G-buffer), [M15](M15_EXPERIMENT_LAB.md) for a single authored mesh. Integration adds [M08](M08_SHADOWS.md) for R5 and [M10](M10_FOLIAGE.md) for R9. Coordinate residency with [M25](M25_ASSET_RESIDENCY.md) before shipping.
- Enables: none (feeds the far LOD of [M10](M10_FOLIAGE.md) and [M18](M18_CLUSTER_LOD.md) if it graduates)
- Sources: octahedral impostor method (Ryan Brucks, "Octahedral Impostors", [ShaderBits](https://shaderbits.com/blog/octahedral-impostors/), 2018), Tiny Glade note §3 (analytic far LOD as the cheaper cousin)
- Skills: `gpu-gems` (`image-post.md` impostors, `geometry-nature.md` trees); offline bakes may use the `graphics-mega-baker` MCP (`impostor`, `ktx2`)

## Requirements
Lanes: `exp-impostors` (R1–R8), `test` (R9).

- [ ] R1 [exp-impostors]: Runtime baker: render a mesh from N×N views on a full or hemi octahedral grid into an atlas: albedo + alpha (`rgba8unorm`), octahedral normal + linear depth (`rgba16float`), optional baked AO. Runs once per mesh in a compute/render job, cached per mesh id.
- [ ] R2 [exp-impostors]: Offline path: the same atlas layout exported to KTX2 for shipped assets. Runtime and offline atlases are interchangeable (one layout in `schema/layouts.json`).
- [ ] R3 [exp-impostors]: Impostor draw: one camera-facing quad per instance through the M06 indirect path. View direction → octahedral cell; 3-frame barycentric blend of the nearest views.
- [ ] R4 [exp-impostors]: Per-frame depth-offset parallax using the baked depth, then `frag_depth` written so impostors intersect the ground and each other correctly. Writes the M07 G-buffer, so it gets sun, shadows, GI and fog like a mesh.
- [ ] R5 [exp-impostors]: Shadow casting: impostors drawn into the M08 cascades using the light direction's octahedral cell.
- [ ] R6 [exp-impostors]: LOD integration: the impostor is the last LOD of a mesh in M06. Transition with a dithered crossfade over a distance band, keyed by stable instance id (no TAA-unfriendly noise).
- [ ] R7 [exp-impostors]: Variants for the lab: full vs. hemi octahedron, 1-frame vs. 3-frame blend, parallax on/off, atlas resolution 8×8 / 12×12 / 16×16 views.
- [ ] R8 [exp-impostors]: Debug view modes `impostor-cell` (chosen frame) and `impostor-blend` (blend weights).
- [ ] R9 [test]: Scenes `impostor-forest.json` (100k trees, M10 generator, impostors past 60 m) and `impostor-turntable.json` (one tree, camera orbiting the transition distance).

- [ ] R10 [exp-impostors]: Include padding, mip-safe borders, view resolution, compression support, eviction and fallback in the bake manifest. At 12×12 views of 128² and 12 B/texel, one atlas pair costs 27 MiB before padding and about 36 MiB with mips. Compare a compact normal/depth layout.

## Verification (built right)
- [ ] V1: `pnpm test:gpu` goldens: `impostor-turntable` at 8 angles; silhouette difference vs. the full mesh ≤ 2% of the mesh's screen pixels at the transition distance.
- [ ] V2: Popping test: orbit across the transition band; compare motion-compensated residual against a matched full-mesh orbit. Target ≤1/255 excess mean absolute change on continuously visible transition pixels. Report disocclusions separately.
- [ ] V3: `pnpm bench impostor-forest` (Desktop-mid budget, dev profile): 100k trees ≤ 1.0 ms of G-buffer time; runtime bake of one tree at 12×12 views ≤ 20 ms, off the frame (spread over frames).

- [ ] V4: Compare peak bytes, bake stalls and GPU p95 against the lowest mesh LOD on desktop and phone. Include atlas churn and compressed format fallback.

## Validation (built the right thing)
- [ ] VA1: Owner flies over `impostor-forest` and cannot spot the transition at normal speed.

## Log
- 2026-12-16: Record created.
