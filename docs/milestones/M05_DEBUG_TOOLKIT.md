# M05: Debug toolkit and agent API

**State:** Planned
**Goal:** Full debug tooling (cameras, orbit, gizmos, grid, wireframe, overlays, inspectors) plus a scriptable `__heph` API, so humans and agents can see and check every later pass.

## Relations
- Depends on: [M03](M03_RUST_CORE.md), [M04](M04_FRAME_GRAPH.md)
- Enables: every later milestone verifies through it
- Decisions: architecture §6 (wireframe), §7 (agent runtime)

## Requirements
Lanes: `debug` (R1–R11), `test` (R12). Runs in parallel with [M06](M06_GPU_DRIVEN_GEOMETRY.md). The whole debug module is lazy-loaded and absent from production builds.

- [ ] R1 [debug]: Camera as data: `{ mode, position, target, yaw, pitch, distance, fovY, near }` serializable to JSON. One active camera; modes `'orbit' | 'fly' | 'top' | 'locked'` (one value).
- [ ] R2 [debug]: Orbit camera: rotate (LMB / one finger), pan (MMB, Shift+LMB / two fingers), dolly to cursor (wheel / pinch), focus selection (`F`), smooth damping. Fly camera: WASD + QE, pointer lock, speed on wheel. `Tab` switches mode with no jump.
- [ ] R3 [debug]: Infinite grid: one fullscreen pass, analytic lines with `fwidth` AA, 1 m / 10 m levels fading with distance, colored X/Z axes, depth-tested against the scene.
- [ ] R4 [debug]: Debug draw API: `line`, `box`, `sphere`, `frustum`, `axes`, `text3d` (billboard SDF digits only), in world space, with color and duration. CPU calls append to one GPU buffer; one instanced draw per frame.
- [ ] R5 [debug]: GPU-side debug draw: shaders `#include "debug/draw.wgsl"` and append lines through an atomic counter into the same buffer (drawn with an indirect call). Use it to show culling bounds and rays from compute.
- [ ] R6 [debug]: Gizmos: translate (axes + planes), rotate (rings), scale (axes + uniform), with world/local space and snapping (0.25 m, 15°, 0.1). Constant screen size. Picking by analytic ray vs. gizmo shapes on the CPU. Edits go through the M03 scene API so they are undoable.
- [ ] R7 [debug]: Selection picking: an id pass (`r32uint`, instance id) rendered only on click; 1×1 readback; selected instance outlined.
- [ ] R8 [debug]: Wireframe: a non-indexed draw that pulls indices from the mesh index buffer bound as storage (`vertex_index` is the index value in indexed draws, so `% 3` only works non-indexed). Barycentric from `vertex_index % 3`, `fwidth` AA, overlay or wireframe-only mode. A tiny compute pass converts M06 indexed indirect args to non-indexed ones.
- [ ] R9 [debug]: View modes (one value), each a small visualize pass in a registry. M05 ships `'lit' | 'normals' | 'depth' | 'wireframe' | 'overdraw'`. Later milestones register theirs (`albedo`, `roughness`, `lod`, `hzb-mip`, `shadow`, `ao`, `gi`…).
- [ ] R9b [debug]: Debug solids pass: forward Lambert + hemisphere ambient for scene instances whose mesh is a built-in primitive (box, sphere, plane, generated in TS). This lets M05 run before M06/M07. M07 replaces `'lit'`; this pass stays as the fallback view.
- [ ] R10 [debug]: Overlay (DOM, `apps/playground/src/components/` atoms/molecules/organisms): FPS, frame/CPU/GPU ms, per-pass GPU bars vs budget (red when over), render scale, tier, draw/dispatch counts, instance and visible counts, VRAM estimate. Pass toggles and view-mode picker. Toggled with `` ` ``.
- [ ] R11 [debug]: Extends `__heph` via `registerAgentApi` (M01 R13): `view(mode)`, `camera.get()` / `camera.set(json)`, `scene.load(json)` / `scene.save()` / `scene.undo()` / `scene.redo()`, `select(handle)`, `capture(texture)` for any named graph texture, `stats()`. Every call returns plain JSON.
- [ ] R12 [test]: Scene JSON format (camera, sun, seed, entities, procgen calls) plus `apps/playground/scenes/debug-room.json` (grid, boxes, spheres, one gizmo target). The golden runner loads scenes by name and captures through `__heph.capture`.

## Verification (built right)
- [ ] V1: `pnpm test:gpu` goldens: `debug-room` in `lit`, `wireframe`, `normals` and `depth`; grid alone at a grazing angle (no moiré beyond tolerance); a gizmo at a fixed camera.
- [ ] V2: Playwright script drags the translate gizmo's X axis by 100 px → the instance moves along X only, and `__heph.scene.undo()` restores it exactly.
- [ ] V3: `__heph.camera.set(json)` then `camera.get()` round-trips; orbit and fly switch with no position change.
- [ ] V4: Clicking an instance selects it; `state().selection` reports its handle.
- [ ] V5: 10k CPU debug lines + 100k GPU debug lines ≤ 0.3 ms GPU (Desktop-mid budget, dev profile, `pnpm bench debug-lines`).
- [ ] V6: `pnpm size` → debug chunk ≤ 30 KB gz, and the production engine chunk contains no debug code (grep the bundle for `__heph`).

## Validation (built the right thing)
- [ ] VA1: Owner navigates, selects, moves, rotates and scales objects with mouse and with touch on a phone, and finds it as fluid as a desktop DCC viewport.
- [ ] VA2: An agent diagnoses a deliberately broken pass (wrong normal sign) using only `__heph` calls and captures.

## Log
- 2026-12-16: Record created.
