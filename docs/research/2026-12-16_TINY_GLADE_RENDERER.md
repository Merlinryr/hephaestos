# Tiny Glade custom rendering engine

**Date:** 2026-12-16
**Status:** Concluded

## Description
Technical teardown of the custom renderer behind *Tiny Glade* (Pounce Light, 2024): stack, techniques, costs, performance, bottlenecks.

## Problem
How does a two-person team ship real-time GI, soft shadows, water, dense foliage and tilt-shift DoF on 10-year-old GPUs, and what does each technique cost?

## Research

**Main source:** Tomasz Stachowiak, *Rendering Tiny Glades With Entirely Too Much Ray Marching*, Graphics Programming Conference 2024, Breda, 12–14 Nov 2024 ([video](https://www.youtube.com/watch?v=jusWW2pPnA0), [GPC archive](https://graphicsprogrammingconference.com/archive/2024/)).
The video itself was not watched. Talk content comes from a timestamped, AI-assisted walkthrough with transcript quotes ([Stream Reducer](https://reducer.xgoose.org/items/11316)). `[mm:ss]` points into the video.

Source tags: **[talk]** GPC 2024 talk via that walkthrough · **[dev]** other developer statement · **[press]** · **[forum]** community claim.

### 1. Team, stack, history
- Two people. Anastasia Opara: procedural generation. Tomasz Stachowiak (h3r2tic, author of [kajiya](https://github.com/EmbarkStudios/kajiya)): rendering. Nobody renders full-time: "besides me doing kind of long, like night shifts". [talk 00:00]
- It began as Opara's hobby to learn rendering while she was at Embark. The question was whether procedural generation could run "on the GPU and in real-time rather than offline". [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Bevy prototype → Bevy + hand-written OpenGL → Vulkan. Bevy could not do the compute shaders they needed "at the time". [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Why they left OpenGL: a "very narrow path" to good performance, and off that path "it might work on your computer, but it's going to crash and burn on others". Vulkan won on validation layers and Linux/cross-platform reach. [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Stack: custom engine written from scratch on Rust + Vulkan + HLSL. Only `bevy_ecs` is kept, from a modified Bevy. Off-the-shelf crates cover splines, background threading and windowing. [talk 00:00, 53:57], [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Rust is "a prerequisite" for deterministic procedural generation and animated infinite undo/redo: "we haven't had a single memory corruption-related crash in the entire development". [talk 53:57]
- Constraints: no mesh shaders, no clusters, no hardware ray tracing requirement. Target is "potato devices", about 10 years old. [talk 00:00, 04:51]
- Geometry is procedural, brick by brick, built in compute shaders. Early cottages had ~1k bricks. Player builds now reach hundreds of thousands of elements: "some of them are just fine working for like 10 FPS". [talk 02:26]
- Lineage only, not shipped tech: kajiya (2021–22) needed RT hardware and used surfels, a clipmap irradiance cache and ReSTIR GI. [dev] [kajiya README](https://github.com/EmbarkStudios/kajiya)

### 2. Frame overview
Order as described in the talk:

1. GPU culling, then thin G-buffer (deferred)
2. Shadows: PCF/PCSS plus screen-space contact rays
3. Deferred lighting: sun, local lights, sky
4. GI and AO
5. Forward water and ice
6. DoF
7. TAA or TGSR
8. Display transform

[talk 09:58, 03:23]

### 3. Geometry: "Nein-ite" GPU-driven instancing [talk 04:51–09:58]
- The name is a joke on Nanite. There are no clusters: one brick is already about one cluster's worth of geometry.
- All sub-meshes of a material share one vertex buffer and slices of one index buffer. A LOD switch is an integer index bump.
- Culling is two-pass HZB:
  1. Draw last frame's visible set, keyed by stable instance IDs.
  2. Build the depth pyramid.
  3. Test everything against it and draw the newly visible delta.
- Visible instances are appended through an atomic counter. One `DrawIndexedIndirect` per material, with draw count = unique meshes and instance count = visible.
- The simple path handles ~1 M brick instances. The target is 2 M.
- Lowest brick LOD is an inverted camera-facing 6-triangle box. The pixel shader does an analytic ray vs. chamfered-box hit, so bevel highlights survive without geometry.
- The G-buffer is deliberately thin. There are only a handful of hand-made materials, so no visibility buffer. Material pre-sorting is enough because grass rarely overlaps buildings and trees sit in front of them.
- Procedural detail is cheap per vertex. Example: plaster damage near windows is one float vertex attribute holding signed distance to the window. [press] [80.lv](https://80.lv/articles/procedural-windows-in-pounce-light-s-tiny-glade-get-an-upgrade/)

### 4. Foliage [talk 08:17–09:58]
- Leaves are expanded billboards. The pixel shader writes depth offsets so leaf layers interleave.
- Writing depth disables early-Z, so overdraw explodes. The fix is an approximate front-to-back order:
  1. A single-pass 1,024-bucket counting sort (radix binning) by distance.
  2. Fixed-size chunks get a local histogram of mesh IDs.
  3. A uniform chunk becomes one draw. A mixed chunk gets one draw per mesh.
- Chunk size is a dial between sort precision and indirect-command count.
- Submitted with `DrawIndexedIndirectCount`, so almost the whole tree workload is one CPU call.
- Result: sorted trees cost ~65% of unsorted on an AMD GPU.
- No details found on grass blades, terrain or wind.

### 5. Sun shadows [talk 11:25–19:10]
- Moment and variance shadow maps were tried and dropped. Thin intersecting roofs and walls make the game "a worst-case generator for Moment Shadow Maps" (light bleeding).
- Shipped: PCF + PCSS contact hardening, normal-offset bias, hand-tuning. Shadow maps use linear depth with point sampling. [also: Timothy Lottes, [X](https://x.com/NOTimothyLottes/status/1864415469861532010)]
- The sun moves continuously, so shadows crawl. A dedicated shadow TAA fixes it:
  - Mean and second moment come from the PCF taps already fetched, in shadow-map space, not a 3×3 screen window.
  - History is clipped to that variance box (Marco Salvi's method).
  - The box shrinks as penumbra softness grows, which kills ghosting.
- Contact shadows come from a custom screen-space march toward the sun, in the Crysis 2 tradition:
  - 3–4 taps match Bend Studio's screen-space shadows.
  - Stable under zoom, with no dispatch-tile restriction.
  - Jittered ray angles give soft penumbrae.
  - Bricks popped out so much that artists reduced brick extrusion.
- Acne fix ("dual sampler"): fetch depth with both a linear and a point sampler. The intersection test uses the furthest value, which cuts the staircase corners that cause self-hits. The thickness test uses the closest value, which keeps true silhouettes. "It just happens to work."
- Miss detection uses vertical bounding lines and conservative step estimates. The marcher source was shared as a GitHub Gist (link not found).

### 6. Local lights and sky [talk 19:10]
- Local lights at launch were a plain `for` loop over lights, each ray-marching its shadow. There was a hard cap of 32 lights; lamps past it did not emit. [talk 56:19]
- The 18 Dec 2024 update removed the cap and added intensity control. [press] [80.lv](https://80.lv/articles/tiny-glade-s-update-with-movable-clutter-multiple-lights-is-here). The talk described the planned method as a light tree + ReSTIR DI, which was "noisier than expected" in early tests [talk 56:19]. What actually shipped is not documented.
- The sky has no physical atmosphere. It uses handcrafted timelines and lerps for art control.
- Clouds are 2D sprites on a big cylinder. Their lighting is baked in Houdini on sphere clusters, hand-painted, and blended across angle-dependent textures by sun direction.
- The sky is the main light source for GI.

### 7. Global illumination ("full potato GI mode") [talk 20:59–37:28, 58:07]
**History (what failed):**
1. MotoGP-style top-down orthographic light map, cone-traced. Broke once players stacked 3D shapes.
2. DDGI world grid. Too sparse on low-end GPUs, so it leaks or darkens small buildings. Probes lag after edits ("phantom shadows"). Continuous time of day invalidates the cache every frame.
3. Lumen / GI-1.0 style screen probes. "Very finicky". The heavy blur loses contact shadows. Probes stick in crevices and flash dark. The SH projection gives a "metallic sheen" on matte surfaces.
4. ReSTIR GI. Spatial resampling was "complete overkill" because outdoor scenes are low-variance. Reservoirs were even less sample-efficient than brute force, since losing candidates contribute nothing. Reservoir exchange is "a little bit too much memory traffic for the potato devices".

**Shipped pipeline:**
- **Rays:** brute-force hemisphere rays at quarter resolution, one ray per 4×4 block (1 ray / 16 px).
- **Tracing order:**
  1. Ray-march screen space.
  2. On failure (occluded or off-screen), trace a BVH of proxy geometry.
  3. If the hit lands on screen, take radiance from the screen buffer anyway. This hides how crude the proxies are.
- **Proxies:** the low-poly collision meshes (no roofs). Voxels and SDFs were considered and rejected.
- **BVH:** a wide BVH, first built with Embree, now with `obvhs`, a Rust crate co-developed with Griffin. Tracing is modelled on an open-source wide-BVH CUDA path tracer (the summary garbles the author's name).
- **Software, not DXR:** "hardware-accelerated DXR ray tracing was out of the question". They needed a deterministic software tracer that behaves the same on all GPUs. [talk 20:59], [dev via press] [HardForum quoting DF](https://hardforum.com/threads/tiny-glade-beautiful-ray-traced-visuals-at-60fps-on-a-gtx-1060.2037236/). The summary sometimes says "hardware ray tracing" for the fallback. That conflicts with its own 20:59 section and with the GTX 760 minimum, so read it as compute-based BVH traversal.
- **Encoding:** radiance goes into L1 spherical harmonics (4 coefficients per channel, like Metro Exodus).
- **Upsampling:** a spatial filter gathers 8 quarter-res rays. SH is then resolved at full resolution with a cross-bilateral filter against per-pixel normals.
- **Denoiser:** based on Dmitry Zhdan's stabilizing recurrent blur (ReBLUR line), in 3 passes:
  1. New samples.
  2. Reproject + gap-fill. If both fail, it reads its own output texture, accepting the race condition.
  3. A tiny spatial blur fed back into history, so the effective kernel grows over time.
  The blur widens when sample count is low and tightens as it rises.
- **AO:** GTAO is the cross-bilateral edge-stopping weight, so GI does not bleed across creases. About 0.2× raw AO is added back for contact detail.
- **Bounces:** one final-gather pass. Feeding last frame's radiance back gives effectively infinite bounces over time.
- **Reference:** offline path tracer at ~3 bounces, checked against Mitsuba. Remaining error is mostly SH projection, not ray count. "Even if you cannot eventually match the reference mode it's very important to have it on hand."
- **Known artefact:** off-screen proxy hits can tint bounces wrongly, e.g. slightly green. [dev] [h3r2tic on X](https://x.com/h3r2tic)

### 8. Water and ice (forward passes after deferred lighting) [talk 03:23–40:46]
**Water:**
- The surface is planar, but planar reflections are avoided because non-planar water is planned.
- Normals: precomputed ripple maps plus local wave textures from creatures.
- **SSR:** full res, 8 linear steps + 3 bisection + 1 secant.
- **2×2 hallucination:** if any ray in a quad hits, neighbours reuse its hit distance. Only fully missed quads go on.
- **Miss compaction:** missed quads are compacted into an indirect buffer, then a half-res dispatch traces only those. This avoids divergent branching in the SSR shader.
- **Fallback:** if the traced hit is off screen, return **black**. It mostly just needs to block the reflection, and waves hide the rest.
- **Refraction:** no Snell's law, because it made ponds look shallow, cost more, and sampled off screen. Instead the view ray is perturbed by the normals and marched 3 linear + 2 bisection steps against an underwater depth pre-pass.
- **Caustics:** wave textures thresholded, then projected along the sun vector.

**Ice:**
- Shadows get TAA first. Everything else is deferred so few rays can be reused.
- Rough reflection at half res against half-res depth. GGX is spherical-cap sampled with ~70% bias, misses are compacted to the BVH trace, and the result is filtered with a cross-bilateral filter weighted by roughness, hit distance and projected lobe width.
- Refraction flips the reflection lobe downward and uses a short full-res march, then a bilateral blur and temporal resolve.
- Cracks are plain meshes with normals steered toward the sun, under Beer's-law absorption.

### 9. Depth of field (tilt-shift) [talk 40:46–50:47]
- **Version 1:** Dennis Gustafsson's single-pass DoF. Foreground stayed sharp against a blurred background, which was accepted as painterly (Ghibli background art reference).
- **Why it changed:** tilt-shift makes the diorama read as tiny ("squee-driven development... maximize cute aggression"). That made correct foreground defocus mandatory. [dev] "10-ish prototypes" [X](https://x.com/h3r2tic/status/1792902694828470357)
- **Rejected:**
  - CoC gather/scatter: fails on foreground occlusion and sloped surfaces.
  - DoF as order-independent transparency.
  - Multi-view reprojection: disocclusion holes.
- **Prototype:** path-traced lens samples ray-marched through screen-space depth. Correct, but it thrashed caches at ~100 ms per frame.
- **Shipped:**
  - The 2D aperture is split into 1D radial slices. Rays in a slice share a footprint and differ only by slope.
  - CoC and linear depth along a slice are prefetched into LDS (local data share) once.
  - Intersections are evaluated in bulk, O(N×M), packed as bitmasks in VGPRs. The first hit comes from `find first bit high`, then a short refinement.
- **Edge-pinching fix:** slices behind an occluder could lock onto the same fallback point. If a hit lies far behind the focal depth, sample a pre-blurred background buffer instead. "I actually don't know how to fix it yet properly... we have a sort of hack."
- **Speed-ups:**
  - Tiles are classified by CoC: low variation runs at half res, edges at full res, deep background gets a plain Gaussian (as in UE5).
  - Mips pre-filter.
  - TAA absorbs residual noise.
  - It works because the art has low dynamic range (few hot highlights).
- **Cost:** ~100 ms → **1.3–1.5 ms at 1440p on an RTX 2080**.
- **Photo mode:** raises sample counts. [Tiny Glade wiki](https://tinyglade.wiki.gg/wiki/Photo_mode)
- **Code:** a simplified non-tiled version was released as a GitHub Gist (link not found).

### 10. AA, upscaling, display transform
- TAA runs at 100% render scale by default. [dev] [Steam v1.13.0](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- TGSR (v1.13.0, Mar 2025) is an in-house temporal upscaler, chosen instead of FSR/XeSS. "TGSR Quality" claims ~50% less GPU power than TAA at 100%, "not 2x frame rate". [dev] [Steam v1.13.0](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- Players dispute the 50%. On Deck, half the wattage needed 0.6 scale without DoF or 0.8 with it. One user did see ~50% on an RTX 4070. [forum] [Steam thread](https://steamcommunity.com/app/2198150/discussions/0/597402766214724660/)
- Display transform is Tony McMapface (Stachowiak's): Reinhard, then a 3D LUT. Highlights take a neutral path to white, avoiding the per-channel "Notorious Six" skew of ACES/Reinhard. It is SDR-only and subjective. For a neutral open alternative he recommends AgX. [talk 50:47–53:57], [repo](https://github.com/h3r2tic/tony-mc-mapface)

### 11. Performance and hardware
- **Minimum:** GTX 760 / R9 270 / Intel Iris Xe, 2 GB VRAM. **Recommended:** GTX 1060. [press] [PCGamingWiki](https://www.pcgamingwiki.com/wiki/Tiny_Glade) (seen via search snippet; the page blocks fetches)
- **Digital Foundry:** "ray-traced visuals" at 60 fps on a GTX 1060. [press] [DF](https://x.com/digitalfoundry/status/1841480384812360166), [ResetEra](https://www.resetera.com/threads/df-tiny-glade-pc-beautiful-rt-visuals-60fps-on-a-gtx-1060.998514/). One commenter says the 1060 footage is 900p upscaled. Unverified. [forum] [HardForum](https://hardforum.com/threads/tiny-glade-beautiful-ray-traced-visuals-at-60fps-on-a-gtx-1060.2037236/)
- **Steam Deck:**
  - Older default render scale was 0.7. [press] [Steam Deck HQ](https://steamdeckhq.com/news/tiny-glade-gets-new-camera-options-steam-deck/)
  - Since v1.13.0: TGSR Quality + 30 fps cap, "cool and quiet", ~3 h battery. [dev] [Steam v1.13.0](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- **Render API:** Vulkan only. [forum] [FEX-Emu wiki](https://wiki.fex-emu.com/index.php/Tiny_Glade)
- **macOS:** in 2024 the developer called the Apple Silicon build "glitchy, and not in a shape to be released". No native release confirmed. [dev] [Steam thread](https://steamcommunity.com/app/2198150/discussions/0/4425436888445659159), [AppleGamingWiki](https://applegamingwiki.com/wiki/Tiny_Glade)

### 12. Cost sheet (every number found)
| Item | Budget / cost | Source |
|---|---|---|
| Bricks | ~1 M instances (target 2 M), 1 indirect draw per material | talk 04:51 |
| Far brick LOD | 6-triangle box + analytic ray-box in PS | talk 04:51 |
| Foliage sort | 1,024 buckets; sorted trees ~65% of unsorted (AMD) | talk 09:58 |
| Contact shadows | 3–4 march taps | talk 14:54 |
| GI rays | 1 ray / 16 px (quarter res), 8-ray spatial reconstruct, L1 SH | talk 27:09+ |
| GI denoise | 3 passes, + 0.2× GTAO | talk |
| Water SSR | full res, 8 linear + 3 bisection + 1 secant; BVH misses at half res | talk 03:23 |
| Water refraction | 3 linear + 2 bisection | talk 04:00 |
| Ice reflection | half res, GGX spherical cap ~70% bias | talk 37:28 |
| DoF | 1.3–1.5 ms @1440p, RTX 2080 (brute force ~100 ms) | talk 48:42 |
| Lights | 32 at launch → unlimited (Dec 2024) | talk 56:19, 80.lv |
| Reference PT | ~3 bounces | talk 58:07 |
| TGSR Quality | ~50% GPU power vs TAA 100% (disputed) | Steam, forum |
| Deck | TGSR Quality, 30 fps, ~3 h | Steam |

### 13. Bottlenecks and failures
- **Player scale:** builds with hundreds of thousands of elements push frame rates to ~10 fps on purpose. [talk 02:26]
- **Pre-Turing NVIDIA:** `DrawIndexedIndirectCount` with a large max count "spam[s] the command processor". The GPU sits idle. Unsolved at talk time. [talk 09:58]
- **Foliage overdraw:** depth-writing leaves lose early-Z. Coarse sorting is the mitigation. [talk 08:17]
- **Memory bandwidth, not ALU,** killed ReSTIR GI on low-end GPUs. [talk 56:19]
- **Thin user geometry** breaks filtered shadows (MSM/VSM) and probe GI (leaks, crevice traps, lag after edits). [talk]
- **Continuous time of day** removes every caching win, so all lighting is temporal. [talk 23:50]
- **Screen-space-first tracing** is view-dependent. Off-screen errors fall to crude proxies or black. [talk]
- **DoF edge pinching** is only hacked around, not solved. [talk 46:51]
- **Local lights** scale linearly. A light tree / ReSTIR DI was in progress. [talk 56:19]

### 14. Rejected or corrected claims
- "Built on Bevy's wgpu renderer" ([foro3d, 2026](https://foro3d.com/en/2026/mayo/rust-y-bevy-en-tiny-glade-construccion-procedural-sin-cuadricula.html)): wrong. The renderer is custom Vulkan.
- "ReSTIR GI ships" (dev post, 2023: "ReSTIR GI is in"): it was a prototype stage. The talk says it was dropped.
- "Hardware RT fallback": see §7. It is a software BVH trace.

### 15. Not found
- Per-pass timings beyond DoF. No full frame breakdown or VRAM budget.
- Grass and terrain rendering, wind.
- Links to the shared GitHub Gists (ray marcher, DoF).
- How proxies and the BVH are refit or rebuilt after edits, and the CPU cost of procedural generation.
- How the light-cap removal was implemented.
- TGSR algorithm details.

## Conclusion
- Tiny Glade is a from-scratch Rust + Vulkan + HLSL renderer (only `bevy_ecs` kept). It fits old GPUs with five cheap tools:
  - Nanite-free GPU-driven instancing with HZB culling.
  - Screen-space-first ray marching everywhere, with a software BVH over collision proxies as fallback.
  - Brute-force 1/16-res GI with a recurrent denoiser and temporal multi-bounce.
  - Variance-clipped shadow TAA.
  - A bitmask-accelerated 1D-slice ray-marched DoF.
- The recurring lesson: try the clever method (MSM, DDGI, screen probes, ReSTIR), then ship the simple one plus temporal filtering.
- No milestone link: none exist yet. If the project adopts any of these techniques, link this note from that milestone.
