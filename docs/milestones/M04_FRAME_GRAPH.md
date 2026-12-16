# M04: Frame graph and loop

**State:** In progress
**Goal:** A frame loop and declarative frame graph that every later pass plugs into, with per-pass GPU timing, dynamic resolution and deterministic stepping built in.

## Relations
- Depends on: [M02](M02_GPU_CORE.md)
- Enables: [M05](M05_DEBUG_TOOLKIT.md), [M06](M06_GPU_DRIVEN_GEOMETRY.md)
- Decisions: architecture D6, D8, §3 (fixed step), §5 (budgets)

## Requirements
Lanes: `graph` (R1–R6, R11), `core` (R7–R10, R12).

- [x] R1 [graph]: Pass interface: `{ name, kind: 'render' | 'compute', reads: string[], writes: string[], setup(ctx), record(encoder, ctx), restore() }`. Resources are referenced by name only. `ctx` gives resolved textures and buffers, `Caps`, frame uniforms and the render/output sizes.
- [x] R2 [graph]: Resource declarations: transient textures sized relative to render size (`{ scale: 1 | 0.5 | 0.25, format }`) or output size, and persistent resources (history buffers, HZB) that survive frames.
- [x] R3 [graph]: Compile step: topological order from reads/writes, cull passes whose outputs nobody reads, fail with the cycle path on a cycle, and alias transients with non-overlapping lifetimes. Recompiles only on config change (pass toggle, resize, tier change), never per frame. Passes that touch the same resource (e.g. `hdr` read-modify-write) run in the order of the app-composed pass list (architecture §3b): stable topological order, ties broken by list position.
- [x] R4 [graph]: History resources double-buffered: `read('taa.history')` gets last frame's, `write` gets this frame's. Swapped by the graph, never by passes.
- [x] R5 [graph]: Profiler. With `timestamp-query`, one query pair per pass, resolved into a ring of readback buffers (no stall). Without it, whole-frame GPU time via `onSubmittedWorkDone`. CPU time per pass `record`. Exposed as `{ pass: { gpuMs, cpuMs } }` rolling medians.
- [x] R6 [graph]: `graph.dump()` returns JSON: ordered passes, each pass's reads/writes, culled passes, transient aliasing map, memory per resource.
- [x] R7 [core]: Loop on `requestAnimationFrame`. Fixed simulation step 1/120 s with an accumulator (max 4 steps per frame), render interpolation alpha passed to frame uniforms.
- [x] R8 [core]: Clock status `'running' | 'paused' | 'stepping'` (one value). `step(n)` advances exactly n fixed steps and renders one frame, for deterministic agent checks.
- [x] R9 [core]: Dynamic resolution controller. Target is frame work time (main-thread CPU + GPU) ≤ 8.33 ms, not the rAF interval, since browsers may cap presentation (e.g. Safari at 60 Hz). It adjusts render scale in 0.05 steps between tier min and 1.0 using GPU time medians, with hysteresis (raise only after 60 frames under 85% budget).
- [x] R10 [core]: Input module: pointer, wheel, keyboard and touch state sampled once per frame into a plain object. Pointer lock for fly camera. No event handlers in gameplay code.
- [x] R11 [graph]: App-composed pass list: `engine.use([...passes])`. The app picks passes (a webapp can skip GI and DoF); no central registry file. Registers `__heph.graph()` and `__heph.passes.toggle(name)`.
- [x] R12 [core]: Registers `__heph.clock` (`pause()`, `resume()`) and `__heph.step(n)`.

## Verification (built right)
- [x] V1: `pnpm check` → Vitest on graph compile: ordering, culling, cycle error text, aliasing (two disjoint transients share memory), history swap.
- [x] V2: `pnpm test:gpu` scene `graph-basic` (compute → render → post chain) matches golden, also with `--caps=min`.
- [x] V3: `__heph.graph()` returns valid JSON whose pass order matches the golden scene's expected order.
- [x] V4: `__heph.clock.pause(); __heph.step(10)` twice from the same state → identical frame captures (pixel-exact on SwiftShader).
- [x] V5: Inject a 12 ms GPU load pass → render scale drops until frame time is under budget, then recovers after the load is removed. Logged in `bench/graph-drs.json`.
- [x] V6: Graph compile of 40 passes ≤ 1 ms. Per-frame CPU overhead of the graph with 20 passes ≤ 0.2 ms (`pnpm bench graph-overhead`).

## Validation (built the right thing)
- [ ] VA1: A lane agent adds a new post pass by writing one file and adding it to the app pass list, without editing `graph/` (one line in the app pass list).
- [ ] VA2: Owner reads one `graph.dump()` and understands the frame without opening code.

## Log
- 2026-12-16: Record created.
- 2026-12-16 [lead, branch `feat/m4-frame-graph` from `feat/m2-gpu-core`]: R1–R12 built. `pnpm check` exit 0 (Vitest: §3b frame order as fixture, reversed list → stable topo order with ties by list position, read-modify-write chain keeps list order, culling + disabled, cycle text `graph cycle: x → y → x`, undeclared and conflicting resources, aliasing of disjoint equal transients, history parity, 40-pass compile < 1 ms; clock accumulator / 4-step cap / step / reset; DRS drop and hysteresis). `pnpm test:gpu`, `--caps=min` and `--lose` exit 0: `clear`, `gpu-smoke` (M02 golden unchanged after moving smoke onto the graph) and new `graph-basic`, `graph-history` mad 0.000%. `graph-basic` golden created with `--update` and checked by eye: a triangle rotated by step-10 time, textured by the compute gradient, Reinhard + sRGB. `pnpm size`: core 13.34 KB gz, gpu 6.13, agent 3.87. `pnpm verify` exit 0.
- 2026-12-16 [lead] notes:
  - R1: `restore(gpu)` builds device objects (boot, device loss, tier change), `setup(ctx)` builds bind groups after every compile, resize or render-scale change, `record(encoder, ctx)` begins its own GPU passes. Both hooks optional. Passes declare the resources they introduce in `resources`; any pass reads them by name. Group 0 is `frameLayout(gpu)` + `ctx.frame` (FrameUniforms). `debug/sample-pass.ts` covers "sample one texture, draw 3 vertices" (smoke blit, basic draw and post).
  - R3 edge rule: a read binds to the nearest preceding writer in list order; a pure reader with none binds to the last writer; a pass that reads and writes a resource with no earlier writer starts its chain. History resources add no edges. So the §3b table compiles to its own order and `hdr` read-modify-write passes keep list order. Culling walks back from canvas writers. Aliasing: transients only, equal descriptor, disjoint `[first, last]`; the first writer must clear or fully overwrite. Recompile on `use()`, toggle, tier change and device loss; resize and render-scale changes only reallocate and re-run `setup`.
  - R5: passes need no cooperation. An empty compute pass writes one timestamp before each graph pass and one after the last (N+1 queries), resolved into a ring of 4 readback buffers; a frame with none free goes untimed. Without `timestamp-query`: submit → `onSubmittedWorkDone`. Real adapter, `graph-basic` 1080p: fill 0.044, draw 0.020, post 0.032 ms GPU. An empty graph reports 0 GPU ms (the engine clear pass is outside the graph). Fallback path (`caps=min`, real adapter): ~4 ms reported for ~0.1 ms of work, all queue latency; DRS stays at 1 and recovers, but drops early when real work passes ~4 ms (`shortcut:` in `profiler.ts`, revisit on the M14 devices without timestamps).
  - R7 contract change: `FrameUniforms.alpha: f32` added through `schema/layouts.json` + `pnpm gen`, in the padding after `frame` (size stays 368). M03 also edits that file: expect a small merge.
  - R4: passes that read or write a history resource re-run `setup` every frame (the graph tracks them), so bind groups follow the parity swap. Scene `graph-history` (trail pass blending `hdr` into `trail.history`, post reading it) has a golden; it is dimmer than `graph-basic` because the post pass sees last frame's trail, as specified.
  - R8: the clock owns simulation time (steps × 1/120 s, never `performance.now()`); `capture()` and `render()` do not advance it. Engine `Status` keeps `'paused'` for the render loop (benchmarks drive frames), distinct from the clock status. `engine.reset()` (`__heph.clock.reset()`, added) sets the clock to step 0, paused, and the graph to frame 0 with freshly zeroed resources (history included), so `reset(); step(10)` is the deterministic start state.
  - Live rebuilds (`use()`, tier change on the same device) skip frames until every pass has new device objects and the graph is recompiled, keeping the frame buffer and profiler; the old pool is destroyed. `tier('low' → 'mid' → 'high')` on `graph-history`: no frame errors.
  - R9: render scale follows DRS only while the clock runs; a paused or stepping clock pins it to 1, so goldens and V4 do not depend on SwiftShader speed. `renderScale` engine option fixes it. Min scale per tier in `TIER_MIN_SCALE` (low 0.5, mid 0.6, high 0.7, a `shortcut:` for M14). Down: median since last change > 8.33 ms after 15 samples; up: 60 frames in a row under 85%.
  - R10: pointer events (mouse, pen, touch), wheel, `KeyboardEvent.code`, pointer lock (`engine.input.lock()` / `unlock()`), sampled once per rAF into `engine.input.state`; gameplay gets it in `update(dt, input)` per fixed step. `dx`, `dy` and `wheel` accumulate until a step consumes them, so motion is neither lost (no step this frame) nor applied twice (several steps). Checked in Chromium via `__heph.input()` (added): held `KeyW` and button 1 show and clear on release; with the clock paused, moves accumulate to dx 40, dy 20, wheel 120 and `step(1)` zeroes them.
  - R11: scenes list passes by name (`passes`), playground maps names to factories. `__heph.graph()`, `__heph.passes.toggle(name)` (toggling `basic.draw` off culls `smoke.fill`), `__heph.profile()`.
  - V3/V4 live in `pnpm test:gpu`: a scene's `order` must equal `__heph.graph()` pass order (`graph-basic` lists its passes reversed), and every scene is captured twice after `clock.reset(); step(10)` and must be byte-identical.
  - V5 (`pnpm bench:drs`, real adapter, 1080p, `debug.load` = 330 overdraw layers at render size): load 13.0 ms / frame 13.2 ms at scale 1 → scale 0.75, settled frame 7.42 ms (≤ 8.33) → load toggled off → back to 1.0 within 2 s. Timeline in `bench/graph-drs.json` (gitignored, like every bench result).
  - V6: `pnpm bench graph-overhead` (20 no-op passes) cpu median 0.140 ms vs `clear` 0.065 ms → graph overhead 0.075 ms per frame (≤ 0.2), timestamp markers included. 40-pass compile is a Vitest assert.
  - `__heph.frames(n)` now returns `{ cpuMs[], profile }` (per-pass medians from timestamps), replacing the M02 `shortcut:`; `pnpm bench` writes per-pass entries.
  - Open: VA1 (lane agent adds a post pass), VA2 (owner reads one dump).
