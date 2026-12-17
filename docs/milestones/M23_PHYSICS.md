# M23: Physics and constraints

**State:** Planned
**Goal:** Evaluate optional physics for interactive sites with one shared simulation clock.

## Relations
- Depends on: [M03](M03_RUST_CORE.md), [M15](M15_EXPERIMENT_LAB.md)
- Enables: Windmill scene, future deformable objects
- References: [Research atlas](../research/README.md), [acceptance](../ACCEPTANCE.md), [workflow](../WORKFLOW.md)

## Requirements
- [ ] R1 [exp-physics]: Implement a small spring and collision baseline. Compare a Rust worker rigid-body adapter on a stack fixture. Record dependency review, license, cold startup, WASM gzip and transfer bytes before adoption.
- [ ] R2 [exp-physics]: Prototype pinned XPBD cloth with bounded substeps and iterations. Use disjoint constraint updates or a separate accumulation stage. Define ownership of authoritative transforms and interpolated poses.
- [ ] R3 [exp-physics]: Publish contact, constraint error and sleep views. Handle reset, dropped ticks, deterministic input replay and device restore. Keep the visual GPU solver separate from CPU gameplay state.

## Verification (built right)
- [ ] V1: Replay 1,200 fixed steps with 30, 60 and 120 Hz rendering. Compare at the same tick. Check finite poses and report maximum penetration, pin drift and residual stretch.
- [ ] V2: For a 1 m hanging cloth fixture require pinned corner drift ≤1 mm and no persistent floor penetration above 1 cm after settling. Test pause and resume without a catch-up burst.
- [ ] V3: Report worker turnaround, GPU p95, synchronization stalls, optional package bytes and a zero-physics build with no solver imports.

## Validation (built the right thing)
- [ ] VA1: Interact with a swinging object and pinned fabric in the Windmill fixture. Judge responsiveness and the effort to attach a constraint.

## Log
- 2026-12-17 · Proposed lab experiment. Record a baseline and stopping rule before implementation.
