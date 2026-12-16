# Tiny Glade custom rendering engine

**Date:** 2026-12-16
**Status:** Open

## Description
Technical teardown of the custom renderer behind *Tiny Glade* (Pounce Light, 2024): stack, techniques, costs, performance, bottlenecks.

## Problem
How does a two-person team ship real-time GI, soft shadows, water, dense foliage and tilt-shift DoF on 10-year-old GPUs, and what does each technique cost?

Coverage: GPC 2024 talk (launch-era renderer) plus official Steam patch notes up to v1.16.5a (Oct 2026).

## Research

**Main source:** Tomasz Stachowiak, *Rendering Tiny Glades With Entirely Too Much Ray Marching*, Graphics Programming Conference 2024, Breda, 12–14 Nov 2024 ([video](https://www.youtube.com/watch?v=jusWW2pPnA0), [GPC archive](https://graphicsprogrammingconference.com/archive/2024/)).
The video itself was not watched. Talk content comes from a timestamped, AI-assisted walkthrough with transcript quotes ([Stream Reducer](https://reducer.xgoose.org/items/11316)). `[mm:ss]` points into the video. Some of the summary's timestamps are garbled: the GI, water and ice sections sit between 27:09 and 37:28 but are stamped 02:57–04:00. Those are cited here as ≈27:09–37:28.

Source tags: **[talk]** GPC 2024 talk via that walkthrough · **[steam]** official Steam store data or patch notes, read in full · **[dev]** other developer statement · **[snippet]** developer text seen only through a search snippet · **[press]** · **[forum]** community claim.

### 1. Team, stack, history
- Two people. Anastasia Opara: procedural generation. Tomasz Stachowiak (h3r2tic, author of [kajiya](https://github.com/EmbarkStudios/kajiya)): rendering. Nobody renders full-time: "besides me doing kind of long, like night shifts". [talk 00:00]
- It began as Opara's hobby to learn rendering while she was at Embark. The question was whether procedural generation could run "on the GPU and in real-time rather than offline". [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Bevy prototype → Bevy + hand-written OpenGL → Vulkan. Bevy could not do the compute shaders they needed "at the time". [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Why they left OpenGL: a "very narrow path" to good performance, and off that path "it might work on your computer, but it's going to crash and burn on others". Vulkan won on validation layers and Linux/cross-platform reach. [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Stack: custom engine written from scratch on Rust + Vulkan + HLSL. Only `bevy_ecs` is kept, from a modified Bevy. Off-the-shelf crates cover splines, background threading and windowing. [talk 00:00, 53:57], [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Rust is "a prerequisite" for deterministic procedural generation and animated infinite undo/redo: "we haven't had a single memory corruption-related crash in the entire development". [talk 53:57]
- Constraints: no mesh shaders, no clusters, no hardware ray tracing requirement. Target is "potato devices", about 10 years old. [talk 00:00, 04:51]
- Minimum Vulkan is 1.2. Shaders must survive iGPUs without 64-bit integers (an Intel Iris Plus workaround in 1.16.1). [steam] [requirements](https://store.steampowered.com/app/2198150/Tiny_Glade/), [1.16 notes](https://store.steampowered.com/news/app/2198150/view/692021394394841187)
- Geometry is procedural, brick by brick, built in compute shaders. Early cottages had ~1k bricks. Player builds now reach hundreds of thousands of elements: "some of them are just fine working for like 10 FPS". [talk 02:26]
- Lineage only, not shipped tech: kajiya (2021–22) needed RT hardware and used surfels, a clipmap irradiance cache and ReSTIR GI. [dev] [kajiya README](https://github.com/EmbarkStudios/kajiya)

### 2. Frame overview
The talk gives no full frame order. Three facts are sourced:

- The G-buffer is thin and deferred.
- Water and ice run as forward passes after deferred lighting.
- DoF noise is handed to TAA, and the display transform is last.

[talk 09:58, ≈27:09–37:28, 48:42, 50:47]. The rest of the order is inferred.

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
- Shipped at launch: PCF + PCSS contact hardening, normal-offset bias, hand-tuning.
- The sun moves continuously, so shadows crawl. A dedicated shadow TAA fixes it:
  - Mean and second moment come from the PCF taps already fetched, in shadow-map space, not a 3×3 screen window.
  - History is clipped to that variance box (Marco Salvi's method).
  - The box shrinks as penumbra softness grows, which kills ghosting.
- Contact shadows come from a custom screen-space march toward the sun, in the Crysis 2 tradition:
  - 3–4 taps match Bend Studio's screen-space shadows.
  - Stable under zoom, with no dispatch-tile restriction.
  - Jittered ray angles give soft penumbrae.
  - Bricks popped out so much that artists reduced brick extrusion.
- Acne fix ("dual sampler"): fetch depth with both a linear and a point sampler. The intersection test uses the furthest value, which cuts the staircase corners that cause self-hits. The thickness test uses the closest value, which keeps true silhouettes. "It just happens to work." Timothy Lottes's "linear with point sampled depth" remark likely refers to this trick ([X](https://x.com/NOTimothyLottes/status/1864415469861532010)).
- Miss detection uses vertical bounding lines and conservative step estimates. Source: [*Depth buffer raymarching for contact shadows, SSGI, SSR, etc.*](https://gist.github.com/h3r2tic/9c8356bdaefbe80b1a22ae0aaee192db) (h3r2tic gist, HLSL).

### 6. Local lights and sky [talk 19:10]
- Local lights at launch were a plain `for` loop over lights, each ray-marching its shadow. There was a hard cap of 32 lights; lamps past it did not emit. [talk 56:19]
- The Dec 2024 update removed the cap and added intensity control. [press] [80.lv](https://80.lv/articles/tiny-glade-s-update-with-movable-clutter-multiple-lights-is-here). The talk described the planned method as a light tree + ReSTIR DI, which was "noisier than expected" in early tests [talk 56:19]. What actually shipped is not documented.
- The sky has no physical atmosphere. It uses handcrafted timelines and lerps for art control.
- Clouds are 2D sprites on a big cylinder. Their lighting is baked in Houdini on sphere clusters, hand-painted, and blended across angle-dependent textures by sun direction.
- The sky is the main light source for GI.

### 7. Global illumination ("full potato GI mode") [talk 20:59–≈37:28, 58:07]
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
- **BVH:** a compressed 8-wide BVH (CWBVH, 80 bytes/node). It was first built with Embree, now with [`obvhs`](https://docs.rs/obvhs), a Rust crate by Griffin (DGriffin91): PLOC BVH2 builder with parallel reinsertion and spatial pre-splits, then collapsed to CWBVH. obvhs credits Stachowiak's initial Rust/Embree builder and HLSL traversal, and Jan van Bergen's CUDA path tracer for the CWBVH approach. [talk 20:59], [obvhs README](https://docs.rs/crate/obvhs/0.3.1/source/README.md)
- v1.16 added roofs to the BVH, so roofs now bounce and block indirect light. "Not the fancy RTX-like ray tracing... ours is very potato so that it can run on old machines." [steam] [1.16 notes](https://store.steampowered.com/news/app/2198150/view/692021394394841187)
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

### 8. Water and ice (forward passes after deferred lighting) [talk ≈27:09–40:46]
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
- v1.16 fixed "blackness from Depth of Field on olde GeForce RTX drivers". [steam] [1.16.0 beta notes](https://store.steampowered.com/news/app/2198150/)

### 10. AA, upscaling, display transform
- TAA runs at 100% render scale by default. [snippet] [Steam v1.13.0](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- TGSR (v1.13.0, Mar 2025) is an in-house temporal upscaler, chosen instead of FSR/XeSS. "TGSR Quality" claims ~50% less GPU power than TAA at 100%, "not 2x frame rate". [snippet] [Steam v1.13.0](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- TGSR is "painstakingly eyeballed and hand-tuned", "cheaper than the big upscalers from GPU vendors, but... not the pinnacle of image quality". There is no DLSS, FSR or XeSS. **TGSR 2.0** (v1.16, Sep 2026) adds "a tiiiiiiny neural network to make better decisions about color" at the same speed as 1.0, and is less ghosty. [steam] [1.16 notes](https://store.steampowered.com/news/app/2198150/view/692021394394841187)
- Players dispute the 50%. On Deck, half the wattage needed 0.6 scale without DoF or 0.8 with it. One user did see ~50% on an RTX 4070. [forum] [Steam thread](https://steamcommunity.com/app/2198150/discussions/0/597402766214724660/)
- Display transform is Tony McMapface (Stachowiak's): Reinhard, then a 3D LUT. Highlights take a neutral path to white, avoiding the per-channel "Notorious Six" skew of ACES/Reinhard. It is SDR-only and subjective. For a neutral open alternative he recommends AgX. [talk 50:47–53:57], [repo](https://github.com/h3r2tic/tony-mc-mapface)

### 11. Performance and hardware
- **Windows minimum (720p):** Vulkan 1.2, 2+ GB VRAM: R9 270, GTX 670 (Kepler, driver 472.12+), Intel Iris Xe. CPU: Ryzen / Core i5 / Snapdragon X Plus (Windows on ARM). 4 GB RAM. Laptop Kepler GPUs are unsupported. [steam] [store requirements](https://store.steampowered.com/app/2198150/Tiny_Glade/)
- **Recommended (1080p):** Vulkan 1.2, 4+ GB VRAM: RX 580, GTX 1060, Arc A380. [steam]
- **Linux minimum:** 3+ GB VRAM (R9 280, GTX 780). X11 only ("bugs with Wayland"). [steam]
- **Digital Foundry:** "ray-traced visuals" at 60 fps on a GTX 1060. [press] [DF](https://x.com/digitalfoundry/status/1841480384812360166), [ResetEra](https://www.resetera.com/threads/df-tiny-glade-pc-beautiful-rt-visuals-60fps-on-a-gtx-1060.998514/). One commenter says the 1060 footage is 900p upscaled. Unverified. [forum] [HardForum](https://hardforum.com/threads/tiny-glade-beautiful-ray-traced-visuals-at-60fps-on-a-gtx-1060.2037236/)
- **Steam Deck:**
  - Older default render scale was 0.7. [press] [Steam Deck HQ](https://steamdeckhq.com/news/tiny-glade-gets-new-camera-options-steam-deck/)
  - Since v1.13.0: TGSR Quality + 30 fps cap, "cool and quiet", ~3 h battery. [snippet] [Steam v1.13.0](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- **Render API:** Vulkan only. [forum] [FEX-Emu wiki](https://wiki.fex-emu.com/index.php/Tiny_Glade)
- **macOS:** shipped officially in May 2026 for Apple silicon only (M1+, A18 Pro in MacBook Neo), macOS 14+. "We ended up rewriting half of our graphics engine to support it well." Tested on only two devices. The Mac graphics API is not stated. In 2024 the build was "glitchy, and not in a shape to be released". [steam] [macOS post](https://store.steampowered.com/news/app/2198150/), [dev] [Steam thread](https://steamcommunity.com/app/2198150/discussions/0/4425436888445659159)
- **Driver workarounds (v1.16.x, 2026):** [steam] [1.16.5a](https://store.steampowered.com/news/app/2198150/view/714540659097207738), [1.16.3/1.16.1](https://store.steampowered.com/news/app/2198150/)
  - Pascal (GTX 10x0) GPU-side memory stomping, which rendered terrain as flickering rock "pillars". Believed to be an NVIDIA driver or hardware bug.
  - AMD UMA iGPUs return OOM at first use when the BIOS frame-buffer size is not "Auto". Fixed with a Vulkan extension hint.
  - Intel Iris Plus lacks 64-bit shader integers.
  - Clutter-picker icons rendered with screen-space GI caused driver timeouts on iGPUs.

### 11b. Post-launch renderer changes (v1.16, Sep 2026) [steam] [1.16 notes](https://store.steampowered.com/news/app/2198150/view/692021394394841187)
- **Grass and plants:** the grass system "just wouldn't scale" to planned larger glades. It was replaced by "a new authoring & rendering system, loosely inspired by 'Nanite Foliage'". It supports flowers and grain, with grass "much more detailed" and "fluffier in the distance". [also [dev diary](https://store.steampowered.com/news/app/2198150/view/684131849711125776)]
- **Fog / participating media:** "complete rewrite". The game switched to **froxels**, which made local lights in fog cheap: lanterns now light the fog. Density, height and ground-clinging are player controls.
- **Shadows:** switched to **Sample Distribution Shadow Maps + receiver-mask-based culling**, so shadow maps fit what the camera sees. For fog, "we also ray trace tiny cascaded shadow maps".
- **GI:** roofs added to the BVH (see §7).
- **TGSR 2.0:** a tiny neural network for colour decisions (see §10).
- **Vulkan backend rewrite:** "easier on the CPU". Heavy builds gain frame rate on strong GPUs.
- **Memory:** fixed per-type pools replaced by dynamic allocation. Most object limits are now 1 M, walls 131,072.
- **Wood:** each plank is a separate procedural piece, like bricks, split around arches, windows and roofs. [dev diary]

### 12. Cost sheet (every number found)
| Item | Budget / cost | Source |
|---|---|---|
| Bricks | ~1 M instances (target 2 M), 1 indirect draw per material | talk 04:51 |
| Far brick LOD | 6-triangle box + analytic ray-box in PS | talk 04:51 |
| Foliage sort | 1,024 buckets; sorted trees ~65% of unsorted (AMD) | talk 09:58 |
| Contact shadows | 3–4 march taps | talk 14:54 |
| GI rays | 1 ray / 16 px (quarter res), 8-ray spatial reconstruct, L1 SH | talk ≈27:09 |
| GI denoise | 3 passes, + 0.2× GTAO | talk |
| Water SSR | full res, 8 linear + 3 bisection + 1 secant; BVH misses at half res | talk ≈27:09–37:28 |
| Water refraction | 3 linear + 2 bisection | talk ≈27:09–37:28 |
| Ice reflection | half res, GGX spherical cap ~70% bias | talk 37:28 |
| DoF | 1.3–1.5 ms @1440p, RTX 2080 (brute force ~100 ms) | talk 48:42 |
| Lights | 32 at launch → unlimited (Dec 2024) | talk 56:19, 80.lv |
| Object limits | most → 1 M (dynamic VRAM alloc); walls 10k → 131,072 (v1.16) | steam |
| Reference PT | ~3 bounces | talk 58:07 |
| TGSR Quality | ~50% GPU power vs TAA 100% (disputed) | snippet, forum |
| Deck | TGSR Quality, 30 fps, ~3 h | snippet |

### 13. Bottlenecks and failures
- **Player scale:** builds reach hundreds of thousands of elements, and some players tolerate ~10 fps. [talk 02:26] Fixed VRAM pools capped object counts until v1.16 moved to dynamic allocation. [steam]
- **Pre-Turing NVIDIA:** `DrawIndexedIndirectCount` with a large max count "spam[s] the command processor". The GPU sits idle. Unsolved at talk time. [talk 09:58]
- **Foliage overdraw:** depth-writing leaves lose early-Z. Coarse sorting is the mitigation. [talk 08:17]
- **ReSTIR GI** was dropped for reservoir-exchange memory traffic on potato GPUs, low scene variance, and worse sample efficiency than brute force. [talk 56:19, ≈27:09]
- **Thin user geometry** breaks filtered shadows (MSM/VSM) and probe GI (leaks, crevice traps, lag after edits). [talk]
- **Continuous time of day** removes every caching win, so all lighting is temporal. [talk 23:50]
- **Screen-space-first tracing** is view-dependent. Off-screen errors fall to crude proxies or black. [talk]
- **DoF edge pinching** is only hacked around, not solved. [talk 46:51]
- **Local lights** scale linearly. A light tree / ReSTIR DI was in progress. [talk 56:19]
- **Grass** did not scale to larger glades. It was rewritten in v1.16. [steam]
- **CPU submission cost:** v1.16's rewritten Vulkan backend is "easier on the CPU", so heavy builds were CPU-bound on strong GPUs. [steam]
- **Driver bugs** across Pascal, AMD UMA and Intel iGPUs are a recurring cost of supporting potato hardware. [steam]

### 14. Rejected or corrected claims
- "Built on Bevy's wgpu renderer" ([foro3d, 2026](https://foro3d.com/en/2026/mayo/rust-y-bevy-en-tiny-glade-construccion-procedural-sin-cuadricula.html)): wrong. The renderer is custom Vulkan.
- "ReSTIR GI ships" (dev post, 2023: "ReSTIR GI is in"): it was a prototype stage. The talk says it was dropped.
- "Hardware RT fallback": see §7. It is a software BVH trace.

### 15. Not found
- Per-pass timings beyond DoF. No full frame breakdown or VRAM budget.
- Grass and terrain rendering, wind.
- Link to the DoF gist (the ray-marcher gist is linked in §5).
- How proxies and the BVH are refit or rebuilt after edits, and the CPU cost of procedural generation.
- How the light-cap removal was implemented.
- TGSR algorithm details. Details of the v1.16 grass system ("Nanite Foliage"-inspired), SDSM implementation, and the Mac graphics API.

## Conclusion
- Tiny Glade is a from-scratch Rust + Vulkan + HLSL renderer (only `bevy_ecs` kept). It fits old GPUs with five cheap tools:
  - Nanite-free GPU-driven instancing with HZB culling.
  - Screen-space-first ray marching everywhere, with a software BVH over collision proxies as fallback.
  - Brute-force 1/16-res GI with a recurrent denoiser and temporal multi-bounce.
  - Variance-clipped shadow TAA.
  - A bitmask-accelerated 1D-slice ray-marched DoF.
- The recurring lesson: try the clever method (MSM, DDGI, screen probes, ReSTIR), then ship the simple one plus temporal filtering.
- Since launch the renderer kept evolving (v1.16): SDSM shadows, froxel fog, Nanite-Foliage-style plants, TGSR 2.0 with a tiny neural net, a new Vulkan backend, and a macOS port.
- Next step to close: watch the [talk](https://www.youtube.com/watch?v=jusWW2pPnA0) and fix the summary-derived details, find the DoF gist, collect per-pass timings.
- Adopted by Hephaestos: mapped to WebGPU in the [architecture note](2026-12-16_HEPHAESTOS_ARCHITECTURE.md) §6 and built in [M06](../milestones/M06_GPU_DRIVEN_GEOMETRY.md)–[M13](../milestones/M13_FOG_LOCAL_LIGHTS.md).
