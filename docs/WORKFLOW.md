# Working on Hephaestos

[Roadmap and ownership](ROADMAP.md) · [Acceptance](ACCEPTANCE.md) · [Research](research/README.md) · [Architecture](research/2026-12-16_HEPHAESTOS_ARCHITECTURE.md)

## Pick up a task

Read the milestone's Relations, open R/V/VA and latest Log. Check the actual implementation and [scripts](../package.json). Record dependencies still under validation. Keep existing logs, IDs and owner decisions intact. Link any new requirement to a check. A code change, a passing test and an owner-approved look are three different events.

## Commands available today

| Command | Evidence |
|---|---|
| `node tools/check-docs.mjs` | Check local Markdown links, milestone index and state, checklist IDs and dependency cycles. External sources and factual claims require manual review. |
| `pnpm dev` | Playground on port 8080. Open the desired scene, for example `/?scene=bricks-occlusion-golden`. |
| `pnpm check` | Rebuild WASM, check generated layouts, typecheck, lint, Vitest and Rust tests. |
| `pnpm size` | Gzip entry budgets and agent runtime leak check. Build WASM first on a clean checkout. |
| `pnpm test:gpu` and `pnpm test:gpu --caps=min` | SwiftShader goldens, full and reduced feature paths. Preserve diff images on failure. |
| `pnpm test:web` | M24 V1–V3 on `/web.html` without cross-origin isolation: SSR import, denied adapter, transparency and pointer at DPR 1 and 2, zero submissions when idle, offscreen or hidden, 20 mount/dispose cycles. |
| `pnpm test:debug`, `pnpm test:geo` | Toolkit and geometry-specific checks. See scripts for real adapter requirements. |
| `pnpm test:temporal` | M07 V7. Jittered pan and stop at the cottage window, fixed edge mask, GI off/on and 75% render scale. |
| `pnpm test:reconstruction` | M07 V8 and M09. Compare moving edges to a 3× linear resolution reference and check flat plaster for GI noise on low and mid. Add `--save` for settled PNGs in `target/`. |
| `pnpm test:gi`, `pnpm test:gi --caps=min` | Screen-space color transfer, wall removal, odd sizes, history rejection and low-tier allocations. Compare `pnpm bench gi-cornell-cottage --tier=mid --gi=0` with `--gi=1`. |
| `pnpm verify` | Check, size and default GPU goldens. Run reduced-capability and specialized tests separately. |
| `pnpm caps` | Browser capabilities under `bench/caps/`. |
| `pnpm bench:cpu`, `pnpm bench:drs`, `pnpm bench bricks-1m` | CPU scene costs, resolution control and isolated scene timings. Check whether the run was gated. |

`pnpm bench all --gate` exists but reports **ungated** until M14a R1 confirms profiles. **Planned commands** include M15's `pnpm lab`. Do not run these as proof until implemented. See [M14](milestones/M14_DEVICE_MATRIX.md) for missing evidence.

## Inspect the same frame

A human selects a camera, inspects normals, depth and motion, toggles the suspect pass and saves a before/after pair. An agent uses the same scene and [development API](../packages/engine/src/core/agent.ts). In the playground console after startup, with a fresh scene for each reproduction:

```js
const h = globalThis.__heph
if (h?.state().status !== 'running') throw Error('Wait for a running playground')
h.clock.pause()
await h.step(10)
const evidence = {
  state: h.state(),
  graph: h.graph(),
  caps: await h.gpu.caps(),
  image: await h.capture('canvas'),
}
h.clock.resume()
```

Capture renders a frame. `h.step(10)` advances ten ticks and renders once. To converge a temporal effect use `await h.frames(96)` or call `h.step()` once per frame. Switch debug views before resetting the clock because a graph rebuild discards history. Keep the sequence identical across runs and avoid inserting extra captures into a temporal comparison. Use `h.profile()` for recent timings. Do not benchmark while capturing. Use the M05 debug tools for buffer and texture checks. The M15 comparison UI and lab namespace are planned. An equivalent manual and scripted action should share one command implementation and produce the same state.

## Evidence to retain

Copy this entry into the milestone Log and link a compact tracked report or durable artifact. Local benchmark JSON can be ignored or overwritten. Never make a local path the only evidence.

```text
Date, milestone/check, author or lane, commit, dirty changes
Scene/version, seed, camera path, frame range, variant and baseline
Device, OS/browser, caps, flags, tier, output/render sizes, active passes
Commands, measured samples, cost and image deltas, link to captures/report
Verdict (pass / fail / ungated / blocked), limitations, next decision, owner VA
```

For a new technique use the [research template](research/TEMPLATE.md). For a scope change update the record, roadmap index, dependent records and architecture together. Preserve previous measurements. Review cross-links, unique IDs and dependency order. A review of documentation requires link and consistency checks. Runtime changes additionally require the applicable checks above and per-scene evidence.
