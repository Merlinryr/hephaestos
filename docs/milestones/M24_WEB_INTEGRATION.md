# M24: Web integration and lifecycle

**State:** In progress
**Goal:** Make a website a first-class host for the engine from first paint to disposal.

## Relations
- Depends on: [M04](M04_FRAME_GRAPH.md), [M05](M05_DEBUG_TOOLKIT.md)
- Enables: Gallery scene and M14c
- References: [Research atlas](../research/README.md), [acceptance](../ACCEPTANCE.md), [workflow](../WORKFLOW.md)

## Requirements
- [x] R1 [core]: Provide an SSR-safe import and a plain TypeScript example. Keep HTML and a poster usable without WebGPU, on adapter failure and while loading. Support transparent compositing, DPR changes, resize and pointer mapping.
- [x] R2 [core]: Offer continuous, on-demand and bounded refinement scheduling. Suspend hidden or offscreen canvases, respect reduced motion, resume with bounded steps and invalidate on changes. Preserve device recovery.
- [x] R3 [core]: Start conservatively. Defer expensive tier calibration and unnecessary WASM until needed. Test a host without cross-origin isolation. Record first useful frame and input readiness separately.
- [x] R4 [core]: Dispose observers, handlers, workers and owned GPU resources on navigation. Provide a host example with two embedded canvases, scroll and DOM overlays. Keep framework adapters outside core.

## Verification (built right)
- [x] V1: Verify SSR import without browser globals and a denied-adapter load. Content, links and fallback remain usable. Check transparent edges and pointer hits at DPR 1 and 2.
- [x] V2: After settling, observe 5 seconds with zero new render submissions for idle, hidden and offscreen cases. Resume on input and verify one invalidation redraws a static scene.
- [ ] V3: Mount and dispose 20 times. Check live resource and listener counts return to baseline. Record cold and warm startup, transferred chunks, long tasks and the effect of deferred calibration.

## Validation (built the right thing)
- [ ] VA1: Navigate the Gallery on desktop and phone with reduced motion enabled and disabled. Confirm scrolling and content remain usable throughout.

## Log
- 2026-12-17 · Proposed core track milestone. Coordinate changes to shared contracts with the lead.
- 2026-12-18 · lead/core · branch `m24/web` from 1b81878. Engine: `schedule` (`continuous` | `on-demand`, default from `prefers-reduced-motion`, followed live), `refine` frames per `invalidate()`, input and resize invalidate; status `hidden` when the canvas leaves the viewport (IntersectionObserver) or the tab hides, `disposed` after `dispose()` (rAF, AbortController for every listener, ResizeObserver, IntersectionObserver, context unconfigure, device destroy; boot aborts if disposed mid-flight). Clock catch-up stays bounded by MAX_STEPS. `alphaMode` option for premultiplied compositing. Pointer maps to canvas pixels (`offset × width / clientWidth`), correct under the tier pixel cap. `calibrate: 'idle'` boots at low and runs the tier benchmark after the first frame. The engine no longer loads WASM; the dev agent reports its version. Marks `heph:input` and `heph:first-frame`. `createSamplePass` is public. SSR import fixed: `culling.ts` evaluated `GPUTextureUsage` at module load. Host example `apps/playground/web.html` + `src/web.ts`: two canvases, posters, scroll, DOM captions, no world renderer, debug module or WASM.
- 2026-12-18 · V1, V2, V3 (partial) · `pnpm test:web`, SwiftShader, Chromium headless, 800×600, host without COOP/COEP (`crossOriginIsolated` false): pass. SSR `ssrLoadModule` of the engine entry in Node; denied adapter keeps posters, text and links; DPR 1 and 2 pointer offset 0 px, transparent corner, opaque orb, 2 partial-alpha edge pixels per row; 5 s idle (on-demand) + offscreen (continuous) and 5 s hidden tab: 0 submissions; input wakes the on-demand canvas; one `invalidate()` = exactly one submission; 20 mount/dispose: JS listeners 53 → 53, every device lost with reason `destroyed`. Cold start marks: input 161 ms, first frame 166 ms (dev server, 51 module requests), no `.wasm` request, no long tasks. Hidden tab is emulated by overriding `document.visibilityState`. `pnpm check` green, `pnpm test:debug` green, `pnpm size` green (gpu 11.99 / 12 KB). `pnpm test:gpu` (full and min): the same 9 lit-scene failures as clean 1b81878, unrelated to M24.
- Open: V3 warm start, production-build transferred chunks and the measured effect of deferred calibration; VA1 on desktop and phone. Safari DPR-only changes rely on the next invalidation (shortcut in `gpu/canvas.ts`). The deferred shading output is opaque: a transparent world canvas needs coverage alpha through TAA and display (shade lane).
