# M24: Web integration and lifecycle

**State:** Planned
**Goal:** Make a website a first-class host for the engine from first paint to disposal.

## Relations
- Depends on: [M04](M04_FRAME_GRAPH.md), [M05](M05_DEBUG_TOOLKIT.md)
- Enables: Gallery scene and M14c
- References: [Research atlas](../research/README.md), [acceptance](../ACCEPTANCE.md), [workflow](../WORKFLOW.md)

## Requirements
- [ ] R1 [core]: Provide an SSR-safe import and a plain TypeScript example. Keep HTML and a poster usable without WebGPU, on adapter failure and while loading. Support transparent compositing, DPR changes, resize and pointer mapping.
- [ ] R2 [core]: Offer continuous, on-demand and bounded refinement scheduling. Suspend hidden or offscreen canvases, respect reduced motion, resume with bounded steps and invalidate on changes. Preserve device recovery.
- [ ] R3 [core]: Start conservatively. Defer expensive tier calibration and unnecessary WASM until needed. Test a host without cross-origin isolation. Record first useful frame and input readiness separately.
- [ ] R4 [core]: Dispose observers, handlers, workers and owned GPU resources on navigation. Provide a host example with two embedded canvases, scroll and DOM overlays. Keep framework adapters outside core.

## Verification (built right)
- [ ] V1: Verify SSR import without browser globals and a denied-adapter load. Content, links and fallback remain usable. Check transparent edges and pointer hits at DPR 1 and 2.
- [ ] V2: After settling, observe 5 seconds with zero new render submissions for idle, hidden and offscreen cases. Resume on input and verify one invalidation redraws a static scene.
- [ ] V3: Mount and dispose 20 times. Check live resource and listener counts return to baseline. Record cold and warm startup, transferred chunks, long tasks and the effect of deferred calibration.

## Validation (built the right thing)
- [ ] VA1: Navigate the Gallery on desktop and phone with reduced motion enabled and disabled. Confirm scrolling and content remain usable throughout.

## Log
- 2026-12-17 · Proposed core track milestone. Coordinate changes to shared contracts with the lead.
