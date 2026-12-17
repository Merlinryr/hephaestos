# M25: Asset streaming and residency

**State:** Planned
**Goal:** Load assets progressively within a measured memory and transfer budget.

## Relations
- Depends on: [M04](M04_FRAME_GRAPH.md), [M06](M06_GPU_DRIVEN_GEOMETRY.md)
- Enables: M14c and production adoption of M17
- References: [Research atlas](../research/README.md), [acceptance](../ACCEPTANCE.md), [workflow](../WORKFLOW.md)

## Requirements
- [ ] R1 [geo]: Extend the M06 GLB path with stable handles, cancellation, placeholders and coarse-first loading. Separate CPU decode, worker transfers, GPU upload and residency.
- [ ] R2 [geo]: Track physical allocations by owner, mip, layer and lifetime. Include staging, pooled slots and replacement overlap. Evict unused levels under pressure and protect in-flight resources.
- [ ] R3 [geo]: Budget uploads per frame and expose pending, resident and evicted states. Define recovery from missing assets and device loss. For KTX2 select a supported format and provide a measured fallback.
- [ ] R4 [geo]: Audit independent entry points, shader registration, worker and WASM imports. Test a minimal page, standard renderer and optional atlas scene.

## Verification (built right)
- [ ] V1: Interrupt loads, navigate away and restore a lost device. No stale handle reuse, orphan uploads or retained scene allocations after disposal.
- [ ] V2: Force a small budget while alternating camera positions. Confirm peak allocations fit the declared limit or fail explicitly when pinned data cannot fit. Record eviction and re-upload counts.
- [ ] V3: Compare build manifests and actual network transfers. Verify an unused feature contributes zero shader, JS, worker and WASM payload. Check compressed and fallback textures against references.

## Validation (built the right thing)
- [ ] VA1: On a throttled Gallery page, interact with the coarse scene while detail streams in. Review stalls and visible transitions.

## Log
- 2026-12-17 · Proposed core track milestone. Coordinate changes to shared contracts with the lead.
