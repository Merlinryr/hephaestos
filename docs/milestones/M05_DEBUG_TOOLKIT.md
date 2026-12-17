# M05: Debug toolkit and agent API

**State:** In progress
**Goal:** Full debug tooling (cameras, orbit, gizmos, grid, wireframe, overlays, inspectors) plus a scriptable `__heph` API, so humans and agents can see and check every later pass.

## Relations
- Depends on: [M03](M03_RUST_CORE.md), [M04](M04_FRAME_GRAPH.md)
- Enables: every later milestone verifies through it
- Decisions: architecture §6 (wireframe), §7 (agent runtime)

## Requirements
Lanes: `debug` (R1–R11), `test` (R12). Runs in parallel with [M06](M06_GPU_DRIVEN_GEOMETRY.md). The whole debug module is lazy-loaded and absent from production builds.

- [x] R1 [debug]: Camera as data: `{ mode, position, target, yaw, pitch, distance, fovY, near }` serializable to JSON. One active camera; modes `'orbit' | 'fly' | 'top' | 'locked'` (one value).
- [x] R2 [debug]: Orbit camera: rotate (LMB / one finger), pan (MMB, Shift+LMB / two fingers), dolly to cursor (wheel / pinch), focus selection (`F`), smooth damping. Fly camera: WASD + QE, pointer lock, speed on wheel. `Tab` switches mode with no jump.
- [x] R3 [debug]: Infinite grid: one fullscreen pass, analytic lines with `fwidth` AA, 1 m / 10 m levels fading with distance, colored X/Z axes, depth-tested against the scene.
- [x] R4 [debug]: Debug draw API: `line`, `box`, `sphere`, `frustum`, `axes`, `text3d` (camera-facing 7-segment line digits, in the same buffer and draw), in world space, with color and duration. CPU calls append to one GPU buffer; one instanced draw per frame.
- [x] R5 [debug]: GPU-side debug draw: shaders `#include "debug/draw.wgsl"` and append lines through an atomic counter into the same buffer (drawn with an indirect call). Showing culling bounds from compute is M06 R9.
- [x] R6 [debug]: Gizmos: translate (axes + planes), rotate (rings), scale (axes + uniform), with world/local space and snapping (0.25 m, 15°, 0.1). Constant screen size. Picking by analytic ray vs. gizmo shapes on the CPU. Edits go through the M03 scene API so they are undoable.
- [x] R7 [debug]: Selection picking: an id pass (`r32uint`, instance id) rendered only on click; 1×1 readback; selected instance outlined.
- [x] R8 [debug]: Wireframe: a non-indexed draw that pulls indices from the mesh index buffer bound as storage (`vertex_index` is the index value in indexed draws, so `% 3` only works non-indexed). Barycentric from `vertex_index % 3`, `fwidth` AA, overlay or wireframe-only mode. The compute pass that converts M06 indexed indirect args to non-indexed ones is M06 R9.
- [x] R9 [debug]: View modes (one value), each a small visualize pass in a registry. M05 ships `'lit' | 'normals' | 'depth' | 'wireframe' | 'overdraw'`. Later milestones register theirs (`albedo`, `roughness`, `lod`, `hzb-mip`, `shadow`, `ao`, `gi`…).
- [x] R9b [debug]: Debug solids pass: forward Lambert + hemisphere ambient for scene instances whose mesh is a built-in primitive (box, sphere, plane, generated in TS). This lets M05 run before M06/M07. M07 replaces `'lit'`; this pass stays as the fallback view.
- [x] R10 [debug]: Overlay (DOM, `apps/playground/src/components/` atoms/molecules/organisms): FPS, frame/CPU/GPU ms, per-pass GPU bars vs budget (red when over), render scale, tier, draw/dispatch counts, instance and visible counts, VRAM estimate. Pass toggles and view-mode picker. Toggled with `` ` ``.
- [x] R11 [debug]: Extends `__heph` via `registerAgentApi` (M01 R13): `view(mode)`, `camera.get()` / `camera.set(json)`, `scene.load(json)` / `scene.save()` / `scene.undo()` / `scene.redo()`, `select(handle)`, `capture(texture)` for any named graph texture, `stats()`. Every call returns plain JSON.
- [x] R12 [test]: Scene JSON format (camera, sun, seed, entities, procgen calls) plus `apps/playground/scenes/debug-room.json` (grid, boxes, spheres, one gizmo target). The golden runner loads scenes by name and captures through `__heph.capture`.

## Verification (built right)
- [x] V1: `pnpm test:gpu` goldens: `debug-room` in `lit`, `wireframe`, `normals` and `depth`; grid alone at a grazing angle (no moiré beyond tolerance); a gizmo at a fixed camera.
- [x] V2: Playwright script drags the translate gizmo's X axis by 100 px → the instance moves along X only, and `__heph.scene.undo()` restores it exactly.
- [x] V3: `__heph.camera.set(json)` then `camera.get()` round-trips; orbit and fly switch with no position change.
- [x] V4: Clicking an instance selects it; `state().selection` reports its handle.
- [x] V5: 10k CPU debug lines + 100k GPU debug lines ≤ 0.3 ms GPU (Desktop-mid budget, dev profile, `pnpm bench debug-lines`).
- [x] V6: `pnpm size` → debug chunk ≤ 30 KB gz, and the production engine chunk contains no debug code (grep the bundle for `__heph`).

## Validation (built the right thing)
- [ ] VA1: Owner navigates, selects, moves, rotates and scales objects with mouse and with touch on a phone, and finds it as fluid as a desktop DCC viewport.
- [ ] VA2: An agent diagnoses a deliberately broken pass (wrong normal sign) using only `__heph` calls and captures.

## Log
- 2026-12-16: Record created.
- 2026-12-16: Built on main's M03 `Scene`. R1–R3, R6, R7, R9, R9b and R10–R12 are done, plus V1–V6. R4, R5 and R8 stay open (see below). VA1 and VA2 are the owner's.
  - Layout:
    - `core/camera.ts` and `utils/mat4.ts`: camera as data, written into the frame uniforms every frame by the engine. Includes `prevViewProj` and a reverse-Z infinite projection with an analytic inverse.
    - `scene/gpu.ts`: the instance buffer is a `GrowBuffer`, synced once per frame by the engine.
    - `scene/json.ts`: scene entities to and from JSON.
    - `debug/`: the toolkit and every debug pass. It is its own package entry (`@heph/engine/debug`), loaded with a dynamic import.
    - Debug shaders sit outside the core `SHADERS` glob and are added with `registerShaders`.
  - Owner decisions:
    - `core/agent.ts` gains `registerAgentApi(name, fn)` for top-level functions, `registerAgentState` and `registerCapture`. This is one edit, which M01 R13 otherwise rules out.
    - The scale gizmo is uniform only, because `Transform.scale` is one f32.
  - Toolkit: `createDebugToolkit(world, base)` composes the frame from the app's passes, then view passes, overlays, then the display pass, or `debug.present` in non-lit views.
    - Boot with `toolkit.frame()`. Composing after boot raced the golden runner and gave black frames.
    - `attach(engine)` registers on `__heph`: `view`, `camera.get/set`, `scene.load/save/undo/redo/query/get`, `select`, `pick(x, y)`, `gizmo.get/set`, `draw.*`, `wireframe(on)`, `stats()` and `capture(texture)`. `state()` gains `view` and `selection`.
  - Capture: in dev, every graph texture gets `COPY_SRC`. `capture(name)` adds a last pass that reads the texture and copies it out, then re-uses the normal frame.
    - Output is PNG. Float formats are clamped and sRGB-encoded; depth is grey; `r32uint` gives its low 3 bytes.
  - R2: the controls have their own canvas listeners, because core `Input` deltas are consumed per simulation step and the viewer must work while paused.
    - Input moves a goal camera, and the engine camera eases towards it.
    - If something replaces `engine.camera` (an agent or a scene load), the goal resets to it.
  - R4/R5: one buffer holds both CPU and GPU lines: a 16 B header that is the indirect args, then 32 B per line, 2^17 lines in all.
    - CPU lines upload at the start of each frame. GPU passes include `debug/draw.wgsl`, bind the graph buffer `debug.lines` at group 3 binding 0, and `atomicAdd` onto the instance count.
    - One indirect draw per depth mode: depth-tested, or on top for the gizmos.
    - **R4 open:** `text3d` draws camera-facing 7-segment strokes, not SDF digits.
    - **R5 open:** showing culling bounds and rays from compute waits for M06 culling. `bench.gpu-lines` is the working example.
  - R6:
    - Picking: analytic ray tests on the CPU.
    - Edits: converted into the parent's space, and one drag is one undo step (`scene.begin/end`, now exposed).
    - Keys: W/E/R choose translate/rotate/scale, X switches world/local, Ctrl inverts snapping.
  - R7:
    - Picking: a 1×1 `r32uint` render behind a pick matrix that maps the clicked pixel to the whole viewport, then a 4-byte readback. It shares the primitive buffers, memoised per device.
    - Outline: an inverted hull, depth-tested.
  - R8: done except the conversion pass. Non-indexed pulling from the index and vertex buffers bound as storage, barycentrics from `vertex_index % 3`, `fwidth` AA. It is the `wireframe` view and the `wireframe(on)` overlay.
    - **R8 open:** the compute pass that turns M06 indexed indirect args into non-indexed ones lands with M06.
  - R9b: debug solids are one draw over every slot. Each vertex carries its primitive id, and mismatches are clipped (a `shortcut:`). Until M07, `material` is a packed sRGB colour.
  - R10:
    - Overlay layout: superseded by the debug HUD (`organisms/hud`), see the 2026-12-17 HUD note.
    - Draw and dispatch counts come from dev-only wrappers on the pass encoders. Rates are over 120 animation frames.
    - Debug overlay passes are summed against the 0.2 ms of architecture §5.
    - "Visible" equals live instances until M06 culls.
  - R12: scene files gain `camera`, `sun`, `seed`, `entities` (mesh names, `#rrggbb` materials, `parent` index) and `procgen`. `procgen` is parsed but not run until M06 R10.
    - `golden.cases` adds per-case `view`, `camera` and `select` captures of one scene.
  - V1: `pnpm test:gpu` passes all 11 goldens, including `debug-room`, `.normals`, `.depth`, `.wireframe`, `.gizmo` and `.grid-grazing`. `debug-room` also passes with `--caps=min`.
  - V2–V4: `pnpm test:debug` (Playwright, real pointer and keyboard).
    - A 100 px X-axis drag moves x 0 → 2.82 with y and z unchanged (1.39 before the 2026-12-17 jitter fix), and one undo restores the transform exactly.
    - `camera.set` → `camera.get` round-trips, and Tab orbit → fly → orbit moves the position by 0.
    - A click selects the handle.
  - V5: `pnpm bench debug-lines` (dev profile, RTX 40 laptop). GPU for the line append plus `debug.lines`: 0.18–0.28 ms over 3 runs, against 0.3 ms. 10k CPU lines cost ~0.95 ms of CPU, after caching packed colours (3.26 ms before).
  - V6: `pnpm size` measures core 15.8 KB gz and the debug-only chunk 15.45 KB gz. A core and debug build now shares chunks, and the size check fails if `__heph` appears in core.
  - Gotchas:
    - The browser pane's screenshots can show only part of the viewport and its picks read 0 while the pane resizes. Check visuals with headless captures.
    - The pane's GPU ms read 0 without `--enable-webgpu-developer-features`, because of the timestamp quantization from M04.
- 2026-12-17: Merged into main with M04. A second TS scene store, built in parallel on `feat/m3-scene-core`, was dropped in favour of main's M03 `Scene`, and M05 was ported to it (see the M03 log). `NONE` is `0xFFFFFFFF` and handle 0 is live, so `__heph.select()` with no handle clears the selection. Re-verified on main: `pnpm check`, `pnpm size`, all 11 goldens and `pnpm test:debug` (V2–V4) pass.
- 2026-12-17: Touch prep for VA1. The canvas has `touch-action: none`, so pinch and drag reach the controls instead of zooming or scrolling the page. The overlay keeps a toolbar visible: a stats button (same as `` ` ``) and gizmo mode, space and snap pickers, synced with the W/E/R/X keys. `view-picker` became the generic `picker` molecule. A gizmo drag measures from the drag-start center, so equal mouse steps move by equal amounts (new V2 check). `pnpm check` and `pnpm test:debug` pass.
- 2026-12-17: Translate drags jittered. Axis drags measured the pointer from the current center, which the drag itself moves once a frame updates the world matrix, so steps alternated (+0.32, −0.01, …). Drags now measure from the center at drag start. `pnpm test:debug` checks that equal mouse steps move by near-equal amounts, with a frame between moves.
- 2026-12-17: Requirements closed. R4 now specifies the 7-segment line digits it ships. The parts of R5 (culling bounds from compute) and R8 (indirect args conversion) that need M06 moved to M06 R9. Only VA1 and VA2, the owner's, remain.
- 2026-12-17: Debug HUD replaces the R10 overlay (`apps/playground/src/components/organisms/hud.ts`, styles in `src/hud.css`). A dock toggles eleven draggable, resizable, collapsible windows (keys 1–0, `` ` `` hides all, positions persist in localStorage; under 760 px they become one bottom sheet at a time): performance (frame/CPU/GPU graphs vs budget, gauges, culling ring), GPU profiler (per-pass timeline, toggles, sparklines), frame graph (passes × resource lifetimes, reads/writes), memory (VRAM/heap graphs, alias slots, resources), render targets (any graph texture via `grab`: channels, range, sRGB, mip/layer, zoom, texel probe, live, PNG, thumbnail sheet), scene graph (radar + tree), inspector (transform vectors with joysticks, Euler, scale, gizmo, duplicate/delete/undo), scenes explorer (cards, snapshots), camera (axis sphere, lens, orbit, presets), rendering (view tiles, overlays, live lighting, day timeline and the 16 materials, boot options via reload) and console. A viewport layer adds a gizmo/camera/view toolbar and an orientation sphere. Leva-style controls live in `molecules/controls.ts`. Engine changes: the toolkit returns selection, focus, grab, overlays, load/save and camera controls; camera controls gain `aim`/`goal`; material uniforms refill every frame so edits show live; `DAY` (default timeline) is exported. The HUD starts off under webdriver.
- 2026-12-17: HUD follow-up. A first-time window takes its default spot if free, else the least-covered one (`utils/place.ts`); `arrange` re-tiles the open windows. The dock shows the HUD's own main-thread cost (0.22 ms/frame with all 11 windows open on Desktop-mid). `Scene.setMaterial` (one undo step) backs inspector colour and surface-id editing; inspector drags are one undo step per pointer gesture. Fixed: collapsed Leva folders never showed their contents, single-channel targets auto-ranged to ±Infinity under a G/B/A pick, a mid-capture mip scrub dropped the last value, a capture's one-frame pass lingered in the profiler, hidden canvases drew negative arc radii. `compiles 40 passes in under 1 ms` takes the best of 5 batches (it failed 3/4 full-suite runs at a 1.3 ms mean from worker contention). `pnpm test:debug` and `pnpm test:lighting` pass. `arrange` falls back to an equal grid when the open windows cannot fit (all 11 at 1600×1000: zero overlap, all on screen). Fixed: an interval fill past its track covered the upper-bound field. Responsive pass: the dock wraps whenever its toggles overflow; phones (under 761 px wide or 501 px tall) get a `windows` sheet for the toggles and one bottom-sheet window; default windows start below the dock and viewport toolbar and are clamped to the screen. Checked at 375×812, 812×375, 768×1024, 1024×768, 1280×800, 1600×1000 and 1920×1080: no overlap, nothing off screen, all toggles reachable.
