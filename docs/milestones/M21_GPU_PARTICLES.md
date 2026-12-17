# M21: GPU particles and spatial hashing

**State:** Planned
**Goal:** Keep particle state on GPU and establish a reusable neighbor-search baseline.

## Relations
- Depends on: [M15](M15_EXPERIMENT_LAB.md)
- Enables: M22 field coupling, optional M23 collision work
- References: [Research atlas](../research/README.md), [acceptance](../ACCEPTANCE.md), [workflow](../WORKFLOW.md)

## Requirements
- [ ] R1 [exp-particles]: Use seeded spawn, fixed-step integration, bounded capacity and GPU-resident position and velocity. Compare analytic motion with neighbor forces.
- [ ] R2 [exp-particles]: Implement a uniform grid or spatial hash with clear, count, prefix and scatter stages. Check cell identity after hash collisions. Report occupancy, overflow and dropped particles.
- [ ] R3 [exp-particles]: Add pointer forces, a debug density view and a scripted Alchemist fixture. Define world units and optional sampling of an external velocity field without CPU readback.

## Verification (built right)
- [ ] V1: Compare neighbor sets against brute force for 512 particles including negative coordinates, coincident points and cell boundaries. No omitted neighbors within the configured support radius.
- [ ] V2: Repeat a 600-step seeded replay. Check finite values, active counts, reset and overflow behavior. Compare with tolerance defined for the selected precision.
- [ ] V3: Profile 10k, 100k and 1M where supported. Report update, neighbor search, draw, overdraw and memory independently. Verify no per-frame CPU state readback in production.

## Validation (built the right thing)
- [ ] VA1: Use the same pointer gesture in the overlay and scripted replay. Confirm that spawn, pause, inspect and reset are understandable.

## Log
- 2026-12-17 · Proposed lab experiment. Record a baseline and stopping rule before implementation.
