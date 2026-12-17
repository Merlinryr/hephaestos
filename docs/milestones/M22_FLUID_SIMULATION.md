# M22: Fluid simulation

**State:** Planned
**Goal:** Build interactive 2D ink and distortion independently of water shading. M21 is needed for the coupled demo only.

## Relations
- Depends on: [M15](M15_EXPERIMENT_LAB.md), [M21](M21_GPU_PARTICLES.md)
- Enables: Alchemist scene, future shallow water
- References: [Research atlas](../research/README.md), [acceptance](../ACCEPTANCE.md), [workflow](../WORKFLOW.md)

## Requirements
- [ ] R1 [exp-fluid]: Start at 256² independent of canvas resolution. Maintain ping-pong velocity, pressure and dye. Define grid spacing, timestep, boundary conditions and texture format fallback.
- [ ] R2 [exp-fluid]: Inject pointer forces, advect, compute divergence, solve pressure with bounded Jacobi iterations and project. Expose stage views and reset. Compare against analytic distortion.
- [ ] R3 [exp-fluid]: Sample velocity in M21 particles on GPU. Define coordinate conversion, cadence, pause and resize behavior. Leave shallow water and volumetric fluids for separate studies.

## Verification (built right)
- [ ] V1: Still water remains still without forcing. For a seeded interior impulse with closed walls, measure RMS divergence immediately before and after projection. Target ≥50% reduction at 256² with a declared iteration cap.
- [ ] V2: Run 600 steps, then pause, resume and resize. Check finite fields, boundary leakage and bounded energy after input stops. Keep reference snapshots and iteration counts.
- [ ] V3: Compare 128², 256² and 512² at 8, 16 and 32 iterations. Report p95, memory, coupled particle delta and idle submissions. Verify the standalone path omits particle code.

## Validation (built the right thing)
- [ ] VA1: Review ink trails under slow touch and rapid pointer motion. Confirm that the field visibly carries dust without lag.

## Log
- 2026-12-17 · Proposed lab experiment. Record a baseline and stopping rule before implementation.
