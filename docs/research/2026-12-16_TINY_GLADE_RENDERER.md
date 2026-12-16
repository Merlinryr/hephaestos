# Tiny Glade custom rendering engine

**Date:** 2026-12-16
**Status:** Open

## Description
Technical teardown of the custom renderer behind *Tiny Glade* (Pounce Light, 2024): stack, techniques, costs, performance and bottlenecks.

## Problem
How does a two-person team ship real-time GI, soft shadows, dense foliage and tilt-shift DoF at 60 fps on a GTX 1060, and what does each technique cost?

## Research

Source tags: **[dev]** developer statement · **[press]** press / Digital Foundry · **[summary]** third-party AI summary of the GPC 2024 talk (not the talk itself) · **[forum]** community or third-party comment. X posts link to the profile when the exact post could not be pinned.
The primary source is Tomasz Stachowiak's talk *Rendering Tiny Glades With Entirely Too Much Ray Marching*, GPC 2024, Breda ([video](https://www.youtube.com/watch?v=jusWW2pPnA0), [GPC archive](https://graphicsprogrammingconference.com/archive/2024/)). **The video and slides were not read for this note.** Talk details come from [reducer.xgoose.org](https://reducer.xgoose.org/items/11316) via search snippets.

### Team and stack
- Two developers. Anastasia Opara does the procedural generation. Tomasz Stachowiak (h3r2tic, author of [kajiya](https://github.com/EmbarkStudios/kajiya), ex-EA SEED / Embark) does the rendering. [dev] [80.lv interview](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- It started as a weekend procedural wall generator. The aim was procedural generation running on the GPU in real time, not offline. [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- History: Bevy prototype → own OpenGL code with compute shaders → Vulkan. Bevy could not do the compute-heavy GPU generation they needed at the time. [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games), [Opara on X, 2021](https://x.com/anastasiaopara/status/1464877805162881026), [Steam FAQ (OpenGL era)](https://steamcommunity.com/app/2198150/discussions/0/3709306945109116212/)
- Vulkan was picked for Linux and cross-platform reach. Stachowiak warns it is "very difficult to use in practice": code off the narrow path works on one machine and crashes on others. [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games)
- Only Bevy's ECS (`bevy_ecs`, in a modified Bevy) remains. The renderer is custom: Rust + Vulkan + HLSL shaders. Existing crates handle splines, background threading and windowing. [dev] [80.lv](https://80.lv/articles/exclusive-tiny-glade-developers-discuss-bevy-proceduralism-publishers-cozy-games), [press] [This Week in Bevy](https://thisweekinbevy.com/issue/2024-06-03-tiny-glade-vj-performances-and-2d-lighting), [summary] [reducer](https://reducer.xgoose.org/items/11316)
- Design goal: scale from ~10-year-old GPUs up to modern ones. No mesh shaders, no cluster rendering, no hardware ray tracing requirement. [summary] [reducer](https://reducer.xgoose.org/items/11316)
- Vulkan is the only render API (Linux/Proton). [forum] [FEX-Emu wiki](https://wiki.fex-emu.com/index.php/Tiny_Glade)
- Lineage, not shipped tech: kajiya (2021–22) used hardware RT, surfels, a clipmap irradiance cache and ReSTIR GI. It needs RT hardware. Tiny Glade is its "potato" successor. [dev] [kajiya README](https://github.com/EmbarkStudios/kajiya), [Embark blog](https://medium.com/embarkstudios/homegrown-rendering-with-rust-1e39068e56a7)

### Geometry: GPU-driven instancing ("Nein-ite")
- Walls, towers and roofs are built from millions of procedurally placed brick instances. [summary] [reducer](https://reducer.xgoose.org/items/11316)
- One `DrawIndexedIndirect` per material pass. Draw count = number of unique mesh variations. Instance count = visible instances. [summary]
- Two-phase occlusion culling against a hierarchical-Z pyramid. Previously visible instances are tracked by stable mesh IDs. [summary]
- Visible instances go through a single-pass 1,024-bucket counting sort (radix binning) to get rough front-to-back order and cut overdraw. [summary]
- Capacity: ~1 M bricks at once on the simple path, with work toward 2 M. [summary]
- Lowest brick LOD is an inverted, camera-facing six-triangle box. [summary]
- Procedural detail is encoded cheaply. Example: window damage on plaster uses one float vertex attribute holding signed distance to windows. [press] [80.lv](https://80.lv/articles/procedural-windows-in-pounce-light-s-tiny-glade-get-an-upgrade/)

### Foliage and trees
- Leaves are expanded geometric billboards. The pixel shader writes depth offsets so leaf layers overlap organically. [summary] [reducer](https://reducer.xgoose.org/items/11316)
- Draws are pre-sorted by material: trees usually sit in front of buildings, grass rarely occludes them. Pre-sorted trees run in ~65% of unsorted time on AMD. [summary]
- No detail found on grass blade generation, terrain, or wind.

### Sun shadows
- Moment and variance shadow maps were tried and dropped. Thin player-built geometry made the game a "worst-case generator for Moment Shadow Maps" (light bleeding). [summary] [reducer](https://reducer.xgoose.org/items/11316)
- Shipped: PCF + PCSS contact hardening, normal-offset bias, heavy hand-tuning. [summary]
- Shadow maps store linear depth and are point-sampled. [forum] graphics engineer after the talk: [Timothy Lottes on X](https://x.com/NOTimothyLottes/status/1864415469861532010)
- Continuous time of day makes shadows crawl, so shadows get their own temporal AA. Neighbourhood statistics come from the shadow-map kernel, not a 3×3 screen window (too small for shadow-map aliasing). The clip box shrinks as penumbra softness grows, cutting ghosting. [summary]
- Depth-map bias kills small contact shadows. A screen-space ray march toward the sun restores them with a few extra taps. [summary]

### Global illumination ("potato GI")
- Diffuse GI is software ray tracing, so it scales to old GPUs. [dev, via press] [HardForum quoting DF](https://hardforum.com/threads/tiny-glade-beautiful-ray-traced-visuals-at-60fps-on-a-gtx-1060.2037236/)
- Rays march in screen space first. They fall back to a BVH of proxy geometry, intersected in compute, only when they leave the screen or are occluded. Screen radiance is reused where possible. [dev] [h3r2tic on X](https://x.com/h3r2tic), [summary]
- Budget: ~1 ray per 16 pixels. [dev] [h3r2tic on X, 2023](https://x.com/h3r2tic), [summary]
- Rejected along the way [summary]:
  - Grid DDGI: invalidated by continuous time of day, leaks on user-edited geometry.
  - Screen-space probes (Lumen-style): probes stuck in crevices → local dark flashing.
  - Full ReSTIR GI: reservoir exchange memory traffic too high on low-end GPUs. Scenes are low-variance, so spatial resampling was cut. Only a temporal reservoir pass remains.
- Timeline: a 2023 dev post says "Lumen is out. ReSTIR GI is in". The talk says ReSTIR was cut down to temporal-only. Read this as prototype → shipped, not as two features. [dev] [h3r2tic on X](https://x.com/h3r2tic), [summary]
- Denoiser: three-pass spatio-temporal recursive feedback filter, adapted from Dmitry Zhdan's recurrent blur (ReBLUR line). GTAO ambient occlusion is the cross-bilateral edge-stopping weight, so GI does not bleed across crevices. [summary]
- Lighting stored in spherical harmonics and denoised as a post-process. Single secondary claim. [forum] [HardForum](https://hardforum.com/threads/tiny-glade-beautiful-ray-traced-visuals-at-60fps-on-a-gtx-1060.2037236/)
- Known artefact: off-screen objects missing from the proxies can give a slight wrong-coloured bounce (e.g. a green tint). [dev] [h3r2tic on X](https://x.com/h3r2tic)

### Reflections
- Traced the same way as diffuse: screen space first, then compute proxy intersection. [dev] [h3r2tic on X, 2023](https://x.com/h3r2tic), [press] [Digital Foundry](https://x.com/digitalfoundry/status/1841480384812360166)

### Depth of field (tilt-shift)
- Tilt-shift DoF is the main reason the scene reads as a miniature. [summary] [reducer](https://reducer.xgoose.org/items/11316)
- Took "10-ish prototypes over the past few months". [dev] [h3r2tic on X](https://x.com/h3r2tic/status/1792902694828470357)
- Method: the 2D camera aperture is split into 1D radial ray marches "in LDS". [summary]
- Cost: ~100 ms → 1.3–1.5 ms at 1440p on an RTX 2080. [summary]
- Photo mode raises sample counts to resolve extreme tilt-shift gradients. [summary], [Tiny Glade wiki](https://tinyglade.wiki.gg/wiki/Photo_mode)

### Lights
- Player lights: capped at 32 (talk). Press for the clutter/lights update said "unlimited lighting sources". Unresolved. [summary] [reducer](https://reducer.xgoose.org/items/11316) vs. [press] [80.lv](https://80.lv/articles/tiny-glade-to-feature-movable-clutter-unlimited-lighting-sources/)
- No detail found on sky/atmosphere model or the time-of-day implementation.

### Anti-aliasing and upscaling
- Default is TAA at 100% render scale. [dev] [Steam 1.13.0 notes](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- v1.13.0 (Mar 2025) adds TGSR, an in-house temporal upscaler, instead of FSR/XeSS. "TGSR Quality" claims ~50% less GPU power than TAA at 100%, "not 2x frame rate" (power vs. performance is non-linear). [dev] [Steam 1.13.0 notes](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- Players dispute the 50%: on Deck, matching 50% wattage needed 0.6 scale without DoF or 0.8 with DoF. One user did see ~50% on an RTX 4070. [forum] [Steam thread](https://steamcommunity.com/app/2198150/discussions/0/597402766214724660/)

### Performance and hardware
- Minimum: GTX 760 / R9 270 / Intel Iris Xe, 2 GB VRAM. Recommended: GTX 1060. [press] [PCGamingWiki](https://www.pcgamingwiki.com/wiki/Tiny_Glade)
- Digital Foundry: "ray-traced visuals" at 60 fps on a GTX 1060. [press] [DF](https://x.com/digitalfoundry/status/1841480384812360166), [ResetEra](https://www.resetera.com/threads/df-tiny-glade-pc-beautiful-rt-visuals-60fps-on-a-gtx-1060.998514/)
- One commenter says the 1060 footage renders at 900p and upscales. Unverified. [forum] [HardForum](https://hardforum.com/threads/tiny-glade-beautiful-ray-traced-visuals-at-60fps-on-a-gtx-1060.2037236/)
- Steam Deck: older default render scale 0.7 (pre-1.13, unconfirmed after). Since 1.13.0: TGSR Quality + 30 fps cap, "cool and quiet", ~3 h battery. [press] [Steam Deck HQ](https://steamdeckhq.com/news/tiny-glade-gets-new-camera-options-steam-deck/), [dev] [Steam 1.13.0 notes](https://store.steampowered.com/news/app/2198150/view/525336841073722747)
- macOS: in 2024 the dev called the Apple Silicon build "glitchy, and not in a shape to be released". Apple lacks the cross-platform path (Vulkan) used elsewhere. No native Mac release confirmed. [dev] [Steam thread](https://steamcommunity.com/app/2198150/discussions/0/4425436888445659159), [AppleGamingWiki](https://applegamingwiki.com/wiki/Tiny_Glade)

### Costs we have numbers for
| Item | Number | Source |
|---|---|---|
| Tilt-shift DoF | ~100 ms → 1.3–1.5 ms, 1440p, RTX 2080 | [summary] |
| Tree pre-sort | ~65% of unsorted cost, AMD | [summary] |
| GI ray budget | 1 ray / 16 px | [dev], [summary] |
| Brick capacity | ~1 M instances (target 2 M) | [summary] |
| Player lights | 32 | [summary] |
| TGSR Quality | ~50% less GPU power vs. TAA 100% | [dev], disputed [forum] |
| Deck | TGSR Quality, 30 fps, ~3 h | [dev] |

### Bottlenecks and lessons
- Thin, user-built geometry breaks filtered shadow techniques (MSM/VSM light bleeding) and probe GI (leaks, crevice traps). [summary]
- Continuous time of day rules out cached/baked lighting and makes shadow aliasing visible, so everything is temporal. [summary]
- Memory bandwidth, not ALU, killed full ReSTIR on low-end GPUs. [summary]
- Overdraw from foliage and bricks is fought with coarse sorting rather than exact ordering. [summary]
- Screen-space-first tracing is cheap but view-dependent. Off-screen errors are patched by coarse proxies. [dev]
- Vulkan portability across drivers is a real cost for a two-person team. [dev]

### Conflicting or rejected claims
- "Built on Bevy's wgpu renderer" ([foro3d, 2026](https://foro3d.com/en/2026/mayo/rust-y-bevy-en-tiny-glade-construccion-procedural-sin-cuadricula.html)): contradicted by the developers (custom Vulkan renderer). Rejected.
- "GI falls back to hardware BVH ray tracing" (one summary snippet): contradicted by the developer ("software ray tracing", "compute-based proxy intersection") and by the GTX 760 minimum spec. Rejected.
- Tony McMapface (Stachowiak's display transform) is not linked to Tiny Glade by any source. Left out.

### Not found
- Per-pass GPU timings and a full frame breakdown.
- Grass and terrain rendering, wind animation.
- Sky/atmosphere model, time-of-day implementation, exposure and tonemapping.
- How proxy geometry is built and how the BVH is updated after edits.
- CPU-side costs: procedural mesh generation, ECS, edit latency.
- VRAM budget.

## Conclusion
- Tiny Glade is a custom Rust + Vulkan + HLSL renderer (only `bevy_ecs` kept). It hits its budget with GPU-driven instancing, software screen-space-first ray tracing at 1 ray / 16 px with temporal-only ReSTIR and a recurrent denoiser, temporally filtered PCSS shadows plus ray-marched contact shadows, and a cheap 1D-decomposed tilt-shift DoF. No hardware RT or mesh shaders.
- Most technique details rest on a third-party summary of the GPC 2024 talk. Next step: watch the [talk](https://www.youtube.com/watch?v=jusWW2pPnA0) and upgrade the [summary] tags. No milestone link (none exist yet).
