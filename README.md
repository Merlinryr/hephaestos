# Hephaestos

A lightweight WebGPU engine for art-directed web experiences and real-time graphics research. TypeScript owns the scene and GPU calls, Rust/WASM handles bulk CPU jobs, and WGSL runs rendering and simulation. The engine is under development.

**Start with the [roadmap](docs/ROADMAP.md)** for direction, current milestone states and the next work. Follow a record's open checks and dated evidence before assuming a feature is ready.

| I want to… | Read |
|---|---|
| Run a scene, debug a frame or reproduce a result | [Human and agent workflow](docs/WORKFLOW.md) |
| Understand rendering order, ownership and data lifetime | [Architecture](docs/research/2026-12-16_HEPHAESTOS_ARCHITECTURE.md) |
| Judge visual quality, performance or download size | [Acceptance and budgets](docs/ACCEPTANCE.md) |
| Explore prior work and future ideas | [Research atlas](docs/research/README.md) |
| Propose or evaluate a new technique | [Experiment template](docs/research/TEMPLATE.md) and [lab milestone](docs/milestones/M15_EXPERIMENT_LAB.md) |

On the current Windows development path, use Node, the pnpm version pinned in [package.json](package.json), Rust stable with the `wasm32-unknown-unknown` target and Binaryen's `wasm-opt` on PATH. Run `pnpm install`, then `pnpm dev`. Use a WebGPU-capable browser at [localhost:8080](http://localhost:8080). GPU tests additionally need Playwright Chromium.

After changing documentation run `node tools/check-docs.mjs` from the repository root.
