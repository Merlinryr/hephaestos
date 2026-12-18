# M15: Experiment lab

**State:** Planned
**Goal:** Make a new rendering technique cheap to try, compare and either graduate or delete: one folder, one manifest, A/B views, quality metrics against a reference, and a perf report, all scriptable by agents.

## Relations
- Depends on: [M05](M05_DEBUG_TOOLKIT.md)
- Enables: [M16](M16_TRANSMISSION.md), [M17](M17_OCTAHEDRAL_IMPOSTORS.md), [M18](M18_CLUSTER_LOD.md), [M19](M19_NEURAL_RENDERING.md), [M20](M20_SILHOUETTE_POM.md), [M21](M21_GPU_PARTICLES.md), [M22](M22_FLUID_SIMULATION.md), [M23](M23_PHYSICS.md), and GI alternatives compared against [M09](M09_GLOBAL_ILLUMINATION.md)
- Decisions: architecture D11, §3b (slots), §4 (experiment folders)

The [M09 world-space GI trial](../research/2026-12-18_WORLD_GI.md) supplies the initial probe and cascade comparison for the lab. Capture leaks, update spikes and stability before graduating either mode.

## Requirements
Lanes: `lab` (R1–R8), `test` (R9). Runs in parallel with [M07](M07_DEFERRED_SHADING.md).

- [ ] R1 [lab]: An experiment is one folder: `packages/engine/src/experiments/<name>/` + `packages/engine/shaders/experiments/<name>/`, plus a research note `docs/research/YYYY-MM-DD_<NAME>.md` using the [research template](../research/TEMPLATE.md). Nothing outside these paths changes to add one.
- [ ] R2 [lab]: `defineExperiment({ name, slot, passes, params, scenes })`. `slot` is a frame-order position from architecture §3b (`gi`, `forward`, `aa`, `geometry`, `post`…) or `'new'`. `params` is a typed schema (number range, enum, color) that drives both the overlay UI and `__heph.lab.set(name, param, value)`.
- [ ] R3 [lab]: Each slot has one active variant (one value: `'baseline' | '<experiment>'`). Switching recompiles the graph without reloading the page or the scene.
- [ ] R4 [lab]: A/B views: a draggable split-screen wipe (both variants render to their own `hdr` and a composite pass shows the wipe) and a flip key that swaps whole frames. Isolate histories and duplicate dependent downstream passes as needed. Measure each variant alone for timing. Label combined preview cost.
- [ ] R5 [lab]: Quality metrics on any two captures (variant vs. baseline, or vs. the M09 reference path tracer once it exists): RMSE, mean relative luminance error, and an error heatmap texture. Computed on the GPU, returned as JSON.
- [ ] R6 [lab]: `pnpm lab <experiment> --scene <s>` runs baseline and variant through the M04 bench path and writes `bench/lab/<experiment>.json`: per-pass ms (median/p95), VRAM delta, quality metrics, and the captures. The agent pastes the summary into the experiment's research note.
- [ ] R7 [lab]: WGSL hot reload in dev: saving a `.wgsl` file invalidates only the pipelines using it, keeps scene, camera and history, and reports compile errors in the overlay without a black frame (last good pipeline stays).
- [ ] R8 [lab]: Buffer inspector: `__heph.lab.read(bufferName, { type, offset, count })` reads back any named graph or experiment buffer as typed JSON, and the overlay shows it as a table. Needed for LOD, neural and BVH debugging.
- [ ] R9 [test]: Template experiment `experiments/_template/` (a pass that tints `hdr`) used by V1–V3, never shipped.

**Graduation rule:** an experiment moves into `render/` only when its lab report beats the baseline on its stated goal, its milestone's V items pass, and the lead approves. Unimported experiments are tree-shaken out of production builds. Preserve negative results and revisit triggers. Remove abandoned code through normal review.

## Verification (built right)
- [ ] V1: An agent copies `_template` to a new name and sees it in the overlay and `__heph.lab.list()`, with `git diff --stat` showing only the two experiment folders and the research note.
- [ ] V2: `__heph.lab.variant('post', '_template')` then `'baseline'` → captures differ, then match the original baseline exactly.
- [ ] V3: `pnpm lab _template --scene debug-room` writes a report with per-pass ms and RMSE > 0.
- [ ] V4: Editing a WGSL file with a syntax error keeps the last frame rendering and shows the error with file and line; fixing it resumes within 1 s, with TAA history intact.
- [ ] V5: `pnpm size`: inspect emitted chunks and shader strings. No experiment JS, WGSL, worker or WASM reaches an app that imports none. Narrow the eager non-debug shader glob before registering experiments.

## Validation (built the right thing)
- [ ] VA1: Owner takes one idea from a paper to a side-by-side split view with numbers in one sitting.
- [ ] VA2: An agent runs a full experiment loop (implement, compare, write the research note) without asking how the lab works.

## Log
- 2026-12-16: Record created.
