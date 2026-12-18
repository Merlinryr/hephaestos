# Hephaestos roadmap

Updated 2026-12-17 · [Architecture](research/2026-12-16_HEPHAESTOS_ARCHITECTURE.md) · [Acceptance and budgets](ACCEPTANCE.md) · [Research atlas](research/README.md) · [Human and agent workflow](WORKFLOW.md)

**Build a lightweight, proprietary WebGPU engine for art-directed interactive worlds, websites and rendering experiments.** A designer should be able to tune a scene by eye and an agent should be able to replay the same change, inspect its intermediate results and measure its cost.

Borrow procedural detail and economical rendering from [Tiny Glade](research/2026-12-16_TINY_GLADE_RENDERER.md). Use [Ocarina of Time for Switch 2](https://www.nintendo.com/us/whatsnew/the-legend-of-zelda-40th-anniversary-celebration-revealed-in-new-nintendo-direct-presentation/) as a visual reference for readable silhouettes, atmosphere, expressive color and the transition from intimate interiors to expansive landscapes. Create original scenes. The Zelda reference implies no knowledge of its renderer.

## Start here

1. **Close the evidence gaps.** Inspect open checks in M01–M06. Reproduce M03 scene update costs and M06 V4 with the current build. Start M14a now. An implementation checkbox alone cannot close a milestone.
2. **Prove two small applications.** Build a lit cottage with M07 and a transparent, on-demand website canvas with M24. Start M25 with one loadable asset. Compare their actual imports and allocations. The website must be able to omit the world renderer.
3. **Make experiments cheap.** Start M15 on the M05 debug scene. Compare a brick wall against SilPOM and distant proxies, then a pointer-driven particle field against a fluid-driven field. Keep a simple baseline in every comparison.
4. **Build the full scene incrementally.** Add shadows, ambient occlusion, foliage and fog before pricing hybrid GI, ice and cinematic effects together. Run M14b after each integration. M14c certifies named presets on named devices.

## Decisions and assumptions

- **A1** TypeScript owns WebGPU, the scene and public API. Rust/WASM worker jobs process bulk data. WGSL owns parallel simulation and rendering. Change the boundary only with measurements including transfers.
- **A2** WebGPU only. Websites keep meaningful HTML and an optional poster when WebGPU is unavailable. The playground explains the failure. No second renderer.
- **A3** [Device and quality targets](ACCEPTANCE.md) are provisional until M14a records owner confirmation. Desktop-mid aims for 120 fps, integrated, Apple and flagship phones for 60, constrained devices for 30. A faster preset is a stretch goal. Record throughput, presentation and visual quality separately.
- Changes to A1–A3 require a dated decision and review of affected contracts. Reopen M01 only for foundation changes.

## Milestones

Each record owns its state, requirements (R), verification (V), owner validation (VA) and dated evidence. This table mirrors the records. Planned · In progress · Done · Dropped. Numbers are stable identifiers, independent of delivery order.

| # | Milestone | State | Record |
|---|---|---|---|
| M01 | Foundations and contracts | In progress | [M01](milestones/M01_FOUNDATIONS.md) |
| M02 | GPU core | In progress | [M02](milestones/M02_GPU_CORE.md) |
| M03 | Scene core and Rust jobs | In progress | [M03](milestones/M03_RUST_CORE.md) |
| M04 | Frame graph and loop | In progress | [M04](milestones/M04_FRAME_GRAPH.md) |
| M05 | Debug toolkit and agent API | In progress | [M05](milestones/M05_DEBUG_TOOLKIT.md) |
| M06 | GPU-driven geometry | In progress | [M06](milestones/M06_GPU_DRIVEN_GEOMETRY.md) |
| M07 | Deferred shading and display | In progress | [M07](milestones/M07_DEFERRED_SHADING.md) |
| M08 | Sun shadows | In progress | [M08](milestones/M08_SHADOWS.md) |
| M09 | Global illumination | In progress | [M09](milestones/M09_GLOBAL_ILLUMINATION.md) · [GPU voxel grid, probes and radiance cascades](research/2026-12-18_WORLD_GI.md) |
| M10 | Foliage | Planned | [M10](milestones/M10_FOLIAGE.md) |
| M11 | Water and ice | Planned | [M11](milestones/M11_WATER_ICE.md) |
| M12 | Tilt-shift depth of field | Planned | [M12](milestones/M12_DEPTH_OF_FIELD.md) |
| M13 | Froxel fog and local lights | Planned | [M13](milestones/M13_FOG_LOCAL_LIGHTS.md) |
| M14 | Device matrix and performance gate | In progress | [M14](milestones/M14_DEVICE_MATRIX.md) |
| M15 | Experiment lab | Planned | [M15](milestones/M15_EXPERIMENT_LAB.md) |
| M16 | Transmission | Planned | [M16](milestones/M16_TRANSMISSION.md) |
| M17 | Octahedral impostors | Planned | [M17](milestones/M17_OCTAHEDRAL_IMPOSTORS.md) |
| M18 | Dynamic cluster LOD | Planned | [M18](milestones/M18_CLUSTER_LOD.md) |
| M19 | Neural rendering | Planned | [M19](milestones/M19_NEURAL_RENDERING.md) |
| M20 | Silhouette parallax occlusion mapping | Planned | [M20](milestones/M20_SILHOUETTE_POM.md) |
| M21 | GPU particles and spatial hashing | Planned | [M21](milestones/M21_GPU_PARTICLES.md) |
| M22 | Fluid simulation | Planned | [M22](milestones/M22_FLUID_SIMULATION.md) |
| M23 | Physics and constraints | Planned | [M23](milestones/M23_PHYSICS.md) |
| M24 | Web integration and lifecycle | In progress | [M24](milestones/M24_WEB_INTEGRATION.md) |
| M25 | Asset streaming and residency | Planned | [M25](milestones/M25_ASSET_RESIDENCY.md) |

## Execution order

| Track | Entry point | Next decisions |
|---|---|---|
| Core | M01 → M02 → M04, with M03 after M01 | M03 + M04 unlock M05 and M06. Start M24 on the loop, M25 on the asset path. M14a uses M04 profiling. |
| Renderer | M06 → M07 → M08 | M12 can start after M07. M08 unlocks M09, M10 and M13. M09 + M13 unlock M11. M14c checks the integrated release. |
| Laboratory | M05 → M15 | M21 → M22, independently M23. M07 enables M20, M16, M17 and M19 prototypes with M15. M18 needs M06 and M15. See records for full prerequisites. |

A working, tested interface unlocks downstream prototypes while upstream validation remains open. Record the interface and outstanding checks. Final integration needs the listed dependencies. M16 needs M09 and M10, M17 needs M08 and M10, and the M19 cache needs M09. No experiment blocks the base renderer. Graduated features join M14b and the presets that ship them.

## Reference scenes

These are creative briefs. Existing fixtures are named in backticks. A proposed scene becomes a test only when its record links a reproducible fixture.

| Original scene | Question | First evidence |
|---|---|---|
| Cottage | Can warm window light and cool shadow separate rooms at dusk? | M07 cottage, M09 wall deletion, M20 grazing brick edges |
| Lost Forest | Do tree crowns remain readable in motion and mist? | M10 forest, M17 orbit and shadow crossover |
| Sunken Temple | Does water preserve submerged detail and believable depth? | M11 shore disocclusion, M13 sun shafts |
| Windmill | Can cloth and machinery share a stable clock? | M23 pinned cloth and collision replay |
| Observatory | Can fine silhouettes survive layered glass? | M16 glass grid and overlapping windows |
| Floating Islands | Does distant geometry scale with visible detail? | M18 camera sweep, compare with `bricks-1m` stress test |
| Alchemist | Can one field drive ink and suspended dust? | M21–M22 seeded pointer replay |
| Gallery | Can the page remain usable before, during and after GPU work? | M24–M25 navigation, unsupported browser and cold load |

## Ownership and parallel work

For solo work the same person can perform each role. When coordinating multiple contributors, agree on ownership before editing.

### Roles
- **Lead (1):** owns this file, `schema/`, `tools/`, root config and every `index.ts` public surface. It splits a milestone into lanes, merges lane branches, and is the only one who changes a contract.
- **Lane worker (1 per lane):** works in its own worktree on branch `m0X/<lane>` and touches only its lane's paths.
- **Reviewer:** reviews correctness, scope and regressions on each lane branch before merge.
- **Verifier:** runs the milestone's V items on the merged branch and ticks them, with output quoted in the Log.

### Lanes and owned paths

Skill names are optional reading aids when installed. The linked contracts and evidence requirements stand on their own. Coordinate cross-lane work explicitly. M24 needs core, GPU and playground changes. M25 needs geometry, GPU, graph and build tooling. M23 worker code belongs to the Rust lane.
Requirement tags (`[gpu]`, `[rust]`…) in each milestone map to these lanes. A requirement touching two lanes is split by the lead before work starts. `render/…` means `packages/engine/src/render/…`; `shaders/…` means `packages/engine/shaders/…`.

| Lane | Owned paths | Load skills |
|---|---|---|
| `lead` | `schema/`, `tools/`, `bench/profiles.json`, root configs, `**/index.ts`, `core/agent.ts`, `docs/ROADMAP.md` | — |
| `gpu` | `packages/engine/src/gpu/`, `packages/engine/shaders/shared/` | — |
| `rust` | `crates/heph/` (except `src/bvh/`); jobs only, scene data stays in TS | — |
| `core` | `packages/engine/src/core/`, `packages/engine/src/scene/`, `packages/engine/src/wasm/` (except `layout.gen.ts`), `packages/engine/src/utils/` | — |
| `graph` | `packages/engine/src/graph/` | gpu-gems |
| `debug` | `packages/engine/src/debug/`, `packages/engine/shaders/debug/`, `apps/playground/src/components/` | shader-craft |
| `geo` | `render/geometry/`, `shaders/geometry/` | gpu-gems |
| `shade` | `render/shading/`, `render/post/`, `shaders/shading/`, `shaders/post/` | gpu-gems, shader-craft |
| `shadow` | `render/shadows/`, `shaders/shadows/` | gpu-gems, shader-craft |
| `gi` | `render/gi/`, `shaders/gi/`, `crates/heph/src/bvh/` | gpu-gems, shader-craft |
| `foliage` | `render/foliage/`, `shaders/foliage/` | gpu-gems |
| `water` | `render/water/`, `shaders/water/` | gpu-gems, shader-craft |
| `fog` | `render/fog/`, `shaders/fog/` | gpu-gems, shader-craft |
| `test` | `tests/`, `apps/playground/scenes/` | — |
| `lab` | `packages/engine/src/lab/`, `shaders/lab/` | — |
| `exp-<name>` | `packages/engine/src/experiments/<name>/`, `shaders/experiments/<name>/`, its research note (`exp-neural` also `tools/neural/`) | per milestone |

### Rules for every agent
1. Read [the workflow](WORKFLOW.md), [CLAUDE.md](../CLAUDE.md), the architecture note §3–§4, and your milestone. Read the Tiny Glade note sections cited by your requirements, and only those.
2. Touch only your lane's paths. If you need a change elsewhere, stop and report it to the lead with the exact diff you need.
3. Never edit generated files (`*.gen.ts`, `layout.rs`, `layout.wgsl`). Change `schema/layouts.json` through the lead.
4. Add no dependency without the lead's approval. Default answer: write the 50 lines. The engine is proprietary: only permissive licences (MIT, Apache-2.0, BSD, Zlib, ISC); no GPL/LGPL/AGPL, and no code copied from repos without a licence. Record the licence with the approval.
5. Every new pass: a `label` on every GPU object, a budget entry in the profiler, an `__heph` toggle, a golden scene.
6. Every optional WebGPU feature you use needs a tested fallback path (`pnpm test:gpu --caps=min`).
7. For documentation changes run `node tools/check-docs.mjs`. For implementation work finish with `pnpm check` green, your R items ticked, and one Log line in the milestone: date, lane, what changed, command output summary.
8. When blocked, isolate the failure, record attempted fixes and identify the remaining dependency. Continue independent checks.
9. Never run `test:gpu --update`. Only the lead or verifier updates goldens, with the diff PNGs attached to the Log.
10. Goldens run on SwiftShader: use the `-golden` scene variants (≤ 20k instances). Full-size scenes are for `bench` only.
11. Follow [acceptance](ACCEPTANCE.md) for all budget and image checks. A development run is diagnostic until its profile and measurement method are verified.
12. For a missing GPU feature, compare a portable approximation, a lower tier and omission. Document cost and choose the simplest acceptable path. See architecture D12.

## Definition of done

Complete R and V with evidence, obtain owner VA, run the applicable [checks](WORKFLOW.md), link retained results in the record and update both states. Record blockers explicitly. A negative research result can close as Dropped with evidence and a revisit condition. Only promoted features enter shipping presets.

## Scope boundary

Optional physics and simulation belong in the lab. Audio, networking, skeletal animation, a general editor, UI framework, WebGL fallback, XR and HDR output need separate proposals. Keep the engine proprietary. [Future research](research/README.md) carries no delivery commitment.
