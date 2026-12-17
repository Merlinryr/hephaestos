# Roadmap

| | |
|---|---|
| **Updated** | 2026-12-16 |
| **Goal** | Hephaestos: a proprietary, lightweight WebGPU + TypeScript + Rust engine for web experiments and interactive experiences, built for full control over complex effects and agentic work. Lightweight: small bundle, few dependencies, low CPU overhead. 120 fps on desktop, 60 fps on mobile, any WebGPU device, full debug tooling, agent-friendly, rendering modeled on [Tiny Glade](research/2026-12-16_TINY_GLADE_RENDERER.md). |
| **Architecture** | [research/2026-12-16_HEPHAESTOS_ARCHITECTURE.md](research/2026-12-16_HEPHAESTOS_ARCHITECTURE.md) |

Status: `Planned` · `In progress` · `Done` · `Dropped`. Each milestone has a record in [milestones/](milestones/) named `M0X_MILESTONE_TITLE.md`.

## Assumptions (flippable; changing one reopens M01)
- **A1:** TypeScript makes every WebGPU call. Rust/wasm (raw C ABI) owns heavy CPU data. Alternative: Rust renders through wgpu-in-wasm.
- **A2:** WebGPU only, with no WebGL2 fallback.
- **A3:** Reference devices (owner to confirm in M14):
  - **Desktop-mid:** RTX 3060 / RX 6600 class, 1080p, Chrome.
  - **Laptop-iGPU:** Iris Xe / Radeon 780M, 1080p output.
  - **Apple:** M1, Safari 26, Retina output.
  - **Phone:** Snapdragon 8 Gen 2 Chrome and iPhone 15 Safari 26.
  - "120 fps" means frame work (main-thread CPU + GPU) ≤ 8.33 ms, measured by the profiler. Browsers may cap presentation below 120 Hz (Safari often does); that does not fail the target. Desktop (Desktop-mid, Apple, Laptop-iGPU): 120 fps, i.e. ≤ 8.33 ms. Mobile (Phone): 60 fps, i.e. ≤ 16.6 ms. Dynamic resolution and quality tiers hold both.

## Milestones

| # | Milestone | State | Record |
|---|---|---|---|
| M01 | Foundations and contracts | In progress | [M01](milestones/M01_FOUNDATIONS.md) |
| M02 | GPU core | In progress | [M02](milestones/M02_GPU_CORE.md) |
| M03 | Rust data core | Planned | [M03](milestones/M03_RUST_CORE.md) |
| M04 | Frame graph and loop | In progress | [M04](milestones/M04_FRAME_GRAPH.md) |
| M05 | Debug toolkit and agent API | In progress | [M05](milestones/M05_DEBUG_TOOLKIT.md) |
| M06 | GPU-driven geometry | In progress | [M06](milestones/M06_GPU_DRIVEN_GEOMETRY.md) |
| M07 | Deferred shading and display | Planned | [M07](milestones/M07_DEFERRED_SHADING.md) |
| M08 | Sun shadows | Planned | [M08](milestones/M08_SHADOWS.md) |
| M09 | Global illumination | Planned | [M09](milestones/M09_GLOBAL_ILLUMINATION.md) |
| M10 | Foliage | Planned | [M10](milestones/M10_FOLIAGE.md) |
| M11 | Water and ice | Planned | [M11](milestones/M11_WATER_ICE.md) |
| M12 | Tilt-shift depth of field | Planned | [M12](milestones/M12_DEPTH_OF_FIELD.md) |
| M13 | Froxel fog and local lights | Planned | [M13](milestones/M13_FOG_LOCAL_LIGHTS.md) |
| M14 | Device matrix and performance gate | Planned | [M14](milestones/M14_DEVICE_MATRIX.md) |
| M15 | Experiment lab | Planned | [M15](milestones/M15_EXPERIMENT_LAB.md) |
| M16 | Transmission | Planned | [M16](milestones/M16_TRANSMISSION.md) |
| M17 | Octahedral impostors | Planned | [M17](milestones/M17_OCTAHEDRAL_IMPOSTORS.md) |
| M18 | Dynamic cluster LOD | Planned | [M18](milestones/M18_CLUSTER_LOD.md) |
| M19 | Neural rendering | Planned | [M19](milestones/M19_NEURAL_RENDERING.md) |

```mermaid
graph LR
  M01 --> M02 & M03
  M02 --> M04
  M03 --> M05 & M06
  M04 --> M05 & M06
  M06 --> M07
  M07 --> M08 & M12
  M08 --> M09 & M10 & M13
  M03 --> M09
  M09 --> M11
  M13 --> M11
  M08 & M09 & M10 & M11 & M12 & M13 --> M14
  M05 --> M15
  M07 & M15 --> M16 & M17 & M19
  M06 & M15 --> M18
  M09 -.-> M19
```

Two tracks. **Track A** (M01–M14) is the production renderer. **Track B** (M15 lab, then M16–M19 experiments) starts once M05 is done and runs beside it. Experiments never block Track A; only graduated ones join the M14 gate. New techniques (e.g. other GI methods against M09) are added as new experiment milestones the same way.

**Waves** (milestones in one wave run in parallel):

| Wave | Milestones | Why |
|---|---|---|
| W0 | M01 | Contracts first, one agent, no parallelism |
| W1 | M02 ∥ M03 | TS GPU layer and Rust core share only the generated layout |
| W2 | M04 | Everything renders through the graph |
| W3 | M05 ∥ M06 | Debug tools verify everything after this |
| W4 | M07 ∥ M15 | The G-buffer is the shared input of all lighting; the lab only needs debug tools |
| W5 | M08 ∥ M12 ∥ M16 ∥ M17 ∥ M18 ∥ M19 | Disjoint passes; experiments live in their own folders |
| W6 | M09 ∥ M10 ∥ M13 | All need sun visibility from M08, nothing from each other |
| W7 | M11 | Ice reuses the M09 BVH; water uses M13 fog |
| W8 | M14 | Gate on real devices |

## Swarm protocol

### Roles
- **Lead (1):** owns this file, `schema/`, `tools/`, root config and every `index.ts` public surface. It splits a milestone into lanes, merges lane branches, and is the only one who changes a contract.
- **Lane worker (1 per lane):** works in its own worktree on branch `m0X/<lane>` and touches only its lane's paths.
- **Reviewer:** runs `/ponytail-review` or `/code-review` on each lane branch before merge.
- **Verifier:** runs the milestone's V items on the merged branch and ticks them, with output quoted in the Log.

### Lanes and owned paths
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
1. Read [CLAUDE.md](../CLAUDE.md), the architecture note §3–§4, and your milestone. Read the Tiny Glade note sections cited by your requirements, and only those.
2. Touch only your lane's paths. If you need a change elsewhere, stop and report it to the lead with the exact diff you need.
3. Never edit generated files (`*.gen.ts`, `layout.rs`, `layout.wgsl`). Change `schema/layouts.json` through the lead.
4. Add no dependency without the lead's approval. Default answer: write the 50 lines. The engine is proprietary: only permissive licences (MIT, Apache-2.0, BSD, Zlib, ISC); no GPL/LGPL/AGPL, and no code copied from repos without a licence. Record the licence with the approval.
5. Every new pass: a `label` on every GPU object, a budget entry in the profiler, an `__heph` toggle, a golden scene.
6. Every optional WebGPU feature you use needs a tested fallback path (`pnpm test:gpu --caps=min`).
7. Finish with `pnpm check` green, your R items ticked, and one Log line in the milestone: date, lane, what changed, command output summary.
8. If blocked for more than one try on the same error, stop, write what you tried in the Log, and hand back.
9. Never run `test:gpu --update`. Only the lead or verifier updates goldens, with the diff PNGs attached to the Log.
10. Goldens run on SwiftShader: use the `-golden` scene variants (≤ 20k instances). Full-size scenes are for `bench` only.
11. Bench V items run on the `dev` profile, with budgets scaled by its factor (`bench/profiles.json`). Numbers on the A3 reference devices are owner-checked (VA and M14).
12. Missing WebGPU feature? Build it (architecture D12): find the paper or talk that solves it, write a `/research` note citing it, implement behind a capability check, and keep the native path for when the browser gains the feature.

### Default thresholds (apply when a V item names none)
- Golden match: mean absolute difference ≤ 0.5% and ≤ 0.1% of pixels off by more than 8/255.
- "Within tolerance" between two render paths (e.g. `--caps=min` vs. full): the golden match rule.
- Reference comparisons (GI, DoF): mean relative luminance error ≤ 5%.
- Temporal stability: mean frame-to-frame delta on a static camera ≤ 1/255.

### Commands (created in M01; every V item uses them)
| Command | Does | Pass signal |
|---|---|---|
| `pnpm check` | typecheck + lint + Vitest + `cargo test` + layouts up to date | exit 0 |
| `pnpm test:gpu` | Playwright headless Chromium, WebGPU on, golden-image diff | exit 0; diffs in `tests/golden/out/` |
| `pnpm bench <scene>` | N frames, timestamp queries, writes `bench/<scene>.json` (median/p95 per pass) | under budget for the resolved tier |
| `pnpm verify` | check + size + test:gpu (CI entry) | exit 0 |
| `pnpm caps` | dumps this browser's WebGPU features and limits to `bench/caps/` | file written |
| `pnpm size` | gzip sizes of engine JS and wasm | engine core ≤ 60 KB, debug ≤ 30 KB (lazy), wasm ≤ 200 KB |
| `pnpm dev` / launch `web` | Playground on :8080 with COOP/COEP | page loads, `__heph.state().status === 'running'` |

### Definition of done (a milestone)
- All R and V items ticked. VA items ticked by the owner.
- `pnpm check`, `pnpm test:gpu`, `pnpm size` green on the merged branch.
- `pnpm bench` results for the milestone's scenes appended to its Log.
- The state here and in the record set to `Done`.

## Out of scope (until a milestone adds it)
Physics, audio, networking, skinned animation, a UI framework, an editor, WebGL fallback, XR, HDR output. Open-sourcing the engine.
