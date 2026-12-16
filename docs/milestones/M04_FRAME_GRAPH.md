# M04: Frame graph and loop

**State:** Planned
**Goal:** A frame loop and declarative frame graph that every later pass plugs into, with per-pass GPU timing, dynamic resolution and deterministic stepping built in.

## Relations
- Depends on: [M02](M02_GPU_CORE.md)
- Enables: [M05](M05_DEBUG_TOOLKIT.md), [M06](M06_GPU_DRIVEN_GEOMETRY.md)
- Decisions: architecture D6, D8, §3 (fixed step), §5 (budgets)

## Requirements
Lanes: `graph` (R1–R6, R11), `core` (R7–R10, R12).

- [ ] R1 [graph]: Pass interface: `{ name, kind: 'render' | 'compute', reads: string[], writes: string[], setup(ctx), record(encoder, ctx), restore() }`. Resources are referenced by name only. `ctx` gives resolved textures and buffers, `Caps`, frame uniforms and the render/output sizes.
- [ ] R2 [graph]: Resource declarations: transient textures sized relative to render size (`{ scale: 1 | 0.5 | 0.25, format }`) or output size, and persistent resources (history buffers, HZB) that survive frames.
- [ ] R3 [graph]: Compile step: topological order from reads/writes, cull passes whose outputs nobody reads, fail with the cycle path on a cycle, and alias transients with non-overlapping lifetimes. Recompiles only on config change (pass toggle, resize, tier change), never per frame. Passes that touch the same resource (e.g. `hdr` read-modify-write) run in the order of the app-composed pass list (architecture §3b): stable topological order, ties broken by list position.
- [ ] R4 [graph]: History resources double-buffered: `read('taa.history')` gets last frame's, `write` gets this frame's. Swapped by the graph, never by passes.
- [ ] R5 [graph]: Profiler. With `timestamp-query`, one query pair per pass, resolved into a ring of readback buffers (no stall). Without it, whole-frame GPU time via `onSubmittedWorkDone`. CPU time per pass `record`. Exposed as `{ pass: { gpuMs, cpuMs } }` rolling medians.
- [ ] R6 [graph]: `graph.dump()` returns JSON: ordered passes, each pass's reads/writes, culled passes, transient aliasing map, memory per resource.
- [ ] R7 [core]: Loop on `requestAnimationFrame`. Fixed simulation step 1/120 s with an accumulator (max 4 steps per frame), render interpolation alpha passed to frame uniforms.
- [ ] R8 [core]: Clock status `'running' | 'paused' | 'stepping'` (one value). `step(n)` advances exactly n fixed steps and renders one frame, for deterministic agent checks.
- [ ] R9 [core]: Dynamic resolution controller. Target is frame work time (main-thread CPU + GPU) ≤ 8.33 ms, not the rAF interval, since browsers may cap presentation (e.g. Safari at 60 Hz). It adjusts render scale in 0.05 steps between tier min and 1.0 using GPU time medians, with hysteresis (raise only after 60 frames under 85% budget).
- [ ] R10 [core]: Input module: pointer, wheel, keyboard and touch state sampled once per frame into a plain object. Pointer lock for fly camera. No event handlers in gameplay code.
- [ ] R11 [graph]: App-composed pass list: `engine.use([...passes])`. The app picks passes (a webapp can skip GI and DoF); no central registry file. Registers `__heph.graph()` and `__heph.passes.toggle(name)`.
- [ ] R12 [core]: Registers `__heph.clock` (`pause()`, `resume()`) and `__heph.step(n)`.

## Verification (built right)
- [ ] V1: `pnpm check` → Vitest on graph compile: ordering, culling, cycle error text, aliasing (two disjoint transients share memory), history swap.
- [ ] V2: `pnpm test:gpu` scene `graph-basic` (compute → render → post chain) matches golden, also with `--caps=min`.
- [ ] V3: `__heph.graph()` returns valid JSON whose pass order matches the golden scene's expected order.
- [ ] V4: `__heph.clock.pause(); __heph.step(10)` twice from the same state → identical frame captures (pixel-exact on SwiftShader).
- [ ] V5: Inject a 12 ms GPU load pass → render scale drops until frame time is under budget, then recovers after the load is removed. Logged in `bench/graph-drs.json`.
- [ ] V6: Graph compile of 40 passes ≤ 1 ms. Per-frame CPU overhead of the graph with 20 passes ≤ 0.2 ms (`pnpm bench graph-overhead`).

## Validation (built the right thing)
- [ ] VA1: A lane agent adds a new post pass by writing one file and adding it to the app pass list, without editing `graph/` (one line in the app pass list).
- [ ] VA2: Owner reads one `graph.dump()` and understands the frame without opening code.

## Log
- 2026-12-16: Record created.
