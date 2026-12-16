# M12: Tilt-shift depth of field

**State:** Planned
**Goal:** Correct foreground and background defocus for a diorama look, using Tiny Glade's 1D-slice ray-marched DoF with workgroup-memory bitmasks, within 0.8 ms.

## Relations
- Depends on: [M07](M07_DEFERRED_SHADING.md) (TAA absorbs the noise)
- Enables: [M14](M14_DEVICE_MATRIX.md)
- Sources: Tiny Glade note §9 (whole section), §12 (cost). Architecture §6 (DoF row)
- Skills: `gpu-gems` (`image-post.md` DoF survey), `shader-craft` (`color-post.md` blur)

## Requirements
Lanes: `shade` (R1–R8, limited to `render/post/dof*` and `shaders/post/dof*`), `test` (R9). Runs in parallel with [M08](M08_SHADOWS.md).

- [ ] R1 [shade]: CoC from linear depth with a tilt-shift focal plane (a tilted plane, not one distance). Parameters live in the camera JSON.
- [ ] R2 [shade]: Brute-force reference: path-traced lens samples ray-marched through screen-space depth, behind a `__heph` toggle (the ~100 ms prototype, §9). Used only for comparisons.
- [ ] R3 [shade]: Shipped path: the 2D aperture split into 1D radial slices. CoC and linear depth along a slice are prefetched into workgroup memory once. Intersections are evaluated in bulk as u32 bitmasks; the first hit comes from `firstLeadingBit`, then a short refinement (§9).
- [ ] R4 [shade]: Edge-pinching fix: if a hit lies far behind the focal depth, sample a pre-blurred background buffer (§9).
- [ ] R5 [shade]: Tile classification by CoC: low variation at half res, edges at full res, deep background with a plain Gaussian on mips (§9).
- [ ] R6 [shade]: Runs before TAA so TAA absorbs residual noise. Photo mode (via `__heph` or app) raises sample counts.
- [ ] R7 [shade]: Tiers: `low` uses only the tile-classified Gaussian path.
- [ ] R8 [shade]: Debug: view modes `coc`, `dof-tiles`.
- [ ] R9 [test]: Scene `diorama-dof.json` (cottage + trees on a base, tilted focal plane).

## Verification (built right)
- [ ] V1: `pnpm test:gpu` golden `diorama-dof`: shipped path vs. brute-force reference after convergence, mean relative error ≤ 5%, with foreground defocus present (foreground-blur probe pixels differ from the sharp capture).
- [ ] V2: Workgroup memory use ≤ 16 KB (default limit), asserted at pipeline creation.
- [ ] V3: `pnpm bench diorama-dof` (Desktop-mid budget, dev profile, 1080p): ≤ 0.8 ms.

## Validation (built the right thing)
- [ ] VA1: Owner sees the diorama read as "tiny" in a side-by-side with DoF off, without obvious edge halos.

## Log
- 2026-12-16: Record created.
