# 2026-12-17 · Window edges and temporal stability

[Atlas](README.md) · [M07](../milestones/M07_DEFERRED_SHADING.md) · [M09](../milestones/M09_GLOBAL_ILLUMINATION.md) · [Resolve](../../packages/engine/shaders/post/taa.wgsl) · [Replay](../../tests/gpu/temporal.mjs)

## Question

Can jitter reveal different surfaces on successive frames at the cottage window even when the average frame passes [acceptance](../ACCEPTANCE.md)? If depth and velocity follow the foreground together, the boundary should flicker less. Reject an improvement that buys stability with long trails, lost thin features or a breach of M07 V4. The provisional desktop-mid budget for TAA and display together is 0.4 ms at 1080p.

## Prior work

Sources checked 2026-12-17. No external code or assets used.

- [Pounce Light, developer replies, September 2024](https://steamcommunity.com/app/2198150/discussions/0/6610810166138629225/) describe deliberate softness and TAA's role in denoising shadows, GI, volumetrics and other effects. [Pounce Light, 1.13 preview, TGSR section](https://store.steampowered.com/news/app/2198150/view/541098171741245254) presents a separate upscaling option. Neither establishes our quality or performance.
- [Nintendo Everything, November 2026, summary of Digital Foundry](https://nintendoeverything.com/zelda-ocarina-of-time-remake-switch-2-frame-rate-resolution/) reports SMAA and FSR 1 in the Switch 2 Ocarina of Time. [Notebookcheck's report on the 1.0.0 notices](https://www.notebookcheck.net/Zelda-Ocarina-of-Time-on-Switch-2-appears-to-skip-DLSS-for-AMD-s-2021-upscaler.1439907.0.html) is corroborating evidence of inclusion. Neither identifies all runtime passes. [Jimenez et al., Computer Graphics Forum 2012](https://www.iryoku.com/smaa/) describe several SMAA modes, including temporal variants. Keep Zelda as an art reference.
- [Yang, Liu and Salvi, Computer Graphics Forum 2020](https://research.nvidia.com/labs/rtr/publication/yang2020survey/), discussion of motion dilation and history validation. Test foreground motion around partial coverage and newly revealed backgrounds separately.
- [Schied et al., HPG 2017, SVGF](https://research.nvidia.com/labs/rtr/publication/schied2017spatiotemporal/), temporal variance and spatial filtering. Compare M09's count-based recurrent blur against a variance-guided version if blotching persists. Judge GI before final TAA so final filtering cannot hide unstable lighting.

## Design

The jittered center alternates between mullion and background. A zero sky depth or depth mismatch discards accumulated color. In M07's output-size compute resolve, choose the largest reverse depth among the center and four diagonal render texels. Fetch unjittered UV velocity there. Keep today's HDR color at the original location. Reproject into the previous RGBA16F color and depth history, retain the YCoCg variance clip and reduce history weight from 0.87 to 0.5655 as motion reaches one output pixel per frame. Current and previous history still cost 16 bytes per output pixel together. Four extra depth loads, no new textures or device features. Risk areas include foreground motion dragged over the background and moving thin highlights.

M08 shadow history, M09 radiance history and M07 final color history serve different purposes. M09 reads opaque light before debug overlays. The lit view draws selection and gizmo overlays before final TAA. The bright selection line has no independent velocity. A still cannot distinguish selection, ghosting, residual GI noise and spatial aliasing. Test with selection cleared first. Use `&taa=0` for a clean no-jitter comparison. The live `__heph.taa(false)` only sets the blend weight to zero.

## Reproduction

Base 1b81878 dirty with M09 stage 2, Windows, headless Chromium, NVIDIA Lovelace, full caps, mid tier. Run `pnpm test:temporal`. The fixed 480×300 cottage at 08:00 has no random geometry. Turn 0.002 radians per frame for 16 frames, then hold. Compare frames 79–95 zero-based over one 16-phase jitter cycle. Stop errors compare the first and eighth held frames to the same phases 64 renders later. The shared mask contains 3,664 high-contrast pixels in the window crop of the unjittered, GI-off control. Values are mean absolute display RGB differences on a 0–255 scale.

| GI | Scale | Resolve | Whole frame | Edges | Stop 1 | Stop 8 |
|---|---:|---|---:|---:|---:|---:|
| Off | 1 | No TAA | 0.000 | 0.00 | 0.35 | 0.07 |
| Off | 1 | Original | 0.302 | 7.74 | 5.15 | 1.21 |
| Off | 1 | Revised | 0.103 | 2.13 | 5.40 | 1.32 |
| On | 1 | Original | 0.348 | 7.66 | 5.58 | 1.85 |
| On | 1 | Dilation only | 0.150 | 2.11 | 6.87 | 2.29 |
| On | 1 | Revised | 0.150 | 2.11 | 5.67 | 1.89 |
| On | 0.75 | Original | 0.484 | 10.24 | 5.53 | 1.91 |
| On | 0.75 | Revised | 0.211 | 2.74 | 5.21 | 1.97 |

## Decision

Iterate. Retain the revised resolve for further testing. The whole-frame average alone missed visible flicker. Native stop error increased slightly. Zero static change with TAA off says nothing about jaggies or moving detail. The edge and stop limits in M07 are regression guards chosen from this fixture, pending owner review. Capture runs give no timing evidence. V4 and phone validation stay open.

Next compare a moving mullion, a newly uncovered sky region, the selected outline and foliage in wind against matched supersampled frames. Measure sharpness and trailing separately while panning and changing render scale. Check local GI, shadows and future reflection histories independently with final TAA disabled. Keep any neural blend experiment in M19 behind the conventional baseline.

## Follow-up · Moving detail and GI noise

2026-12-17, 1b81878 dirty, same adapter and fixture. The preceding revision is the baseline below. [Three.js WebGPU TRAA](https://threejs.org/examples/webgpu_postprocessing_traa) and [WebGPU SSGI](https://threejs.org/examples/webgpu_postprocessing_ssgi.html) are useful visual comparisons for independent temporal effects. [Wolfe et al., scalar spatiotemporal blue noise, 2021](https://research.nvidia.com/publication/2021-12_scalar-spatiotemporal-blue-noise-masks) motivates checking spatial and temporal error separately. No demo timings or external samples used.

The [resolve](../../packages/engine/shaders/post/taa.wgsl) now stores bounded YCoCg and nearest reverse depth at output resolution. Reconstruct the present sample from a smooth cubic tent in that same color space. Sample depth without interpolation. Moving pixels on mid and high use a five-tap Catmull–Rom approximation. Low uses one bilinear history sample. Stationary pixels reuse the depth lookup's color. Increase the base blend from 0.89 to 0.935 over 32 stationary camera frames. Motion reduces that weight. A fixed high weight failed the stop check. Reflected jitter pairs cost moving detail in the reduced-scale test, so keep the original Halton sequence.

Run [the replay](../../tests/gpu/reconstruction.mjs) with `pnpm test:reconstruction --save`. Windows, headless Chromium, RTX 4070 Laptop, full caps, developer timestamps. Same 08:00 lighting. After 16 warmup renders, pan 0.003 radians per frame. Use eight matched frames at 400×250 against 1200×750 without TAA, downsampled in display space. Disable GI and shadows for this edge test. For reference green-channel gradients over 60, report mean absolute green-channel error in display levels and the ratio of summed gradient magnitudes. This is a geometric edge proxy. It cannot certify radiometric accuracy or moving foliage.

| Tier | Render scale | Error before → after | Contrast before → after |
|---|---:|---:|---:|
| Low | 1 | 28.11 → 20.17 | 86.6% → 89.5% |
| Low | 0.75 | 33.29 → 24.79 | 78.2% → 82.7% |
| Mid | 1 | 28.11 → 18.47 | 86.6% → 93.7% |
| Mid | 0.75 | 33.29 → 22.73 | 78.2% → 87.7% |

With GI on, V7 edge delta dropped from 2.11 to 1.04 native and 2.74 to 1.39 at 75%. Eighth-frame error after stopping rose from 1.89 to 2.19 and 1.97 to 2.34 respectively. Both pass the existing 2.5 limit. Keep testing fast disocclusions. The new moving-edge and plaster guards are fixture-specific regression thresholds set after these comparisons.

At 960×800 with shadows and jitter on, compare [previous mid](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/reconstruction-before.png), [current mid](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/reconstruction-mid.png) and [current low](../../bench/reports/chromium-nvidia-lovelace/1b81878-dirty/reconstruction-low.png). In a fixed plaster crop, the RMS difference from four neighbors eight pixels away fell from 0.594 to 0.416 green levels. RMS change over 16 renders fell from 0.880 to 0.679. Mid graph allocation fell from 116,096,108 to 109,952,108 bytes. Low stayed at 67,594,284 bytes.

After captures, the camera oscillates for 32 warmup and 97 measured animation callbacks. Both presets reached approximately 120 callbacks/s. Rolling median GPU frame and TAA times were 1.223 and 0.135 ms on low, 1.584 and 0.141 ms on mid. This is one laptop at a fixed scale. Mobile performance, display latency, selected objects, dynamic scale transitions and owner approval remain open.
