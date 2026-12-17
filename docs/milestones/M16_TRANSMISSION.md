# M16: Transmission

**State:** Planned
**Goal:** Glass, liquids and thin translucent materials: rough screen-space transmission with thickness, IOR and volume absorption, plus sorted transparency, run as lab experiments until one graduates.

## Relations
- Depends on: [M07](M07_DEFERRED_SHADING.md) (`hdr`, G-buffer), [M15](M15_EXPERIMENT_LAB.md) for the prototype. Integration adds [M10](M10_FOLIAGE.md) for sorting and [M09](M09_GLOBAL_ILLUMINATION.md) for the reference BSDF.
- Enables: none
- Sources: glTF `KHR_materials_transmission`, `KHR_materials_volume`, `KHR_materials_ior`, `KHR_materials_dispersion` ([Khronos glTF extensions](https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos)). Tiny Glade note §8 (refraction without Snell). Architecture §3b slot `forward`
- Skills: `gpu-gems` (`lighting-shadows.md` refraction), `shader-craft` (`sdf-light-gi.md`, `color-post.md` blur)

## Requirements
Lanes: `exp-transmission` (R1–R8), `geo` (R9), `gi` (R10), `test` (R11).

- [ ] R1 [exp-transmission]: Reuse the shared M07 opaque scene color copy after lighting and any enabled fog, with a mip chain (`hdr.opaque`). Rough transmission picks the mip from roughness and thickness.
- [ ] R2 [exp-transmission]: Forward transmissive pass in the `forward` slot: GGX transmission lobe, IOR, thickness (per-material + optional texture), Beer–Lambert attenuation (color, distance). Refraction offset in screen space from the view ray and normal; off-screen samples fall back to the sky.
- [ ] R3 [exp-transmission]: Transparent instances sorted back to front with the M10 counting sort (or a CPU sort when under 1k instances), drawn through the M06 indirect path.
- [ ] R4 [exp-transmission]: Variant `thin`: thin-walled surfaces (no refraction offset, only tinting and blur) for leaves, paper, curtains.
- [ ] R5 [exp-transmission]: Variant `dispersion`: per-channel IOR, 3 taps.
- [ ] R6 [exp-transmission]: Variant `layers2`: a second depth layer (depth peeling once) so glass behind glass is visible. Known limit of the baseline: transmissive objects do not see each other.
- [ ] R7 [exp-transmission]: Non-refractive alpha (smoke cards, UI in 3D) via weighted blended OIT as a separate variant, compared against sorted alpha.
- [ ] R8 [exp-transmission]: Debug view modes `transmission-mip`, `thickness`.
- [ ] R9 [geo]: `.glb` import maps the four KHR extensions above to material fields.
- [ ] R10 [gi]: The M09 reference path tracer gains a dielectric BSDF, so transmission is compared against ground truth.
- [ ] R11 [test]: Scenes `glass-grid.json` (roughness × IOR spheres on a checker) and `glass-cottage.json` (windows, bottles, a water jug).

## Verification (built right)
- [ ] V1: `pnpm test:gpu` goldens for `glass-grid` in each variant, and `--caps=min`.
- [ ] V2: `pnpm lab transmission --scene glass-grid`: mean relative luminance error vs. the reference path tracer ≤ 10% in the glass region (refraction is approximate; record the number).
- [ ] V3: `pnpm bench glass-cottage` (Desktop-mid budget, dev profile): baseline transmission ≤ 0.5 ms at 1080p with 50 glass objects.

## Validation (built the right thing)
- [ ] VA1: Owner judges frosted and clear glass convincing in `glass-cottage`, and picks which variants graduate.

## Log
- 2026-12-16: Record created.
