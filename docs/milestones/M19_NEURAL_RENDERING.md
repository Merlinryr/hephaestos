# M19: Neural rendering

**State:** Planned
**Goal:** A tiny-MLP runtime in WGSL (inference and on-GPU training), plus a training bridge fed by engine captures, so neural techniques can be tried as lab experiments within a frame budget.

## Relations
- Depends on: [M07](M07_DEFERRED_SHADING.md) (G-buffer features, TAA), [M15](M15_EXPERIMENT_LAB.md); the radiance-cache experiment also needs [M09](M09_GLOBAL_ILLUMINATION.md)
- Enables: none
- Sources: Tiny Glade note §10 (TGSR 2.0: "a tiiiiiiny neural network" for colour decisions in the upscaler). Müller et al., *Real-time Neural Radiance Caching for Path Tracing*, SIGGRAPH 2021. Vaidyanathan et al., *Random-Access Neural Compression of Material Textures*, SIGGRAPH 2023. [tiny-cuda-nn](https://github.com/NVlabs/tiny-cuda-nn) (fully fused MLP design)
- Skills: `gpu-gems` (`gpgpu.md`), `shader-craft` (`perf-math.md`)

## Requirements
Lanes: `exp-neural` (all; also owns `tools/neural/`).

- [ ] R1 [exp-neural]: Spike: measure on each `pnpm caps` device what tiny-MLP throughput WGSL reaches with `shader-f16` and `subgroups`, and whether any matrix extension (e.g. Chromium's experimental subgroup matrices) or WebNN–WebGPU buffer sharing is usable. Not verified yet; record the findings in the research note before building on them.
- [ ] R2 [exp-neural]: Fully fused MLP in WGSL: width 16–64, ≤ 4 hidden layers, ReLU / LeakyReLU / sine activations, weights in a storage buffer, activations in workgroup memory. f16 path with `shader-f16`, f32 fallback. One include, `shaders/experiments/neural/mlp.wgsl`, generic over sizes via preprocessor defines.
- [ ] R3 [exp-neural]: Input encodings: frequency (sin/cos) and a small multiresolution hash grid (Instant-NGP style) in a storage buffer.
- [ ] R4 [exp-neural]: Weights format: the `safetensors` subset (JSON header + raw f16/f32 tensors), so PyTorch exports load directly.
- [ ] R5 [exp-neural]: On-GPU training: forward + backward + Adam in WGSL compute for online learning (needed for radiance caching). Loss and step count exposed through `__heph.lab`.
- [ ] R6 [exp-neural]: Training bridge: `tools/neural/` (Python + PyTorch, outside the engine bundle) trains offline from datasets dumped by `__heph.lab.dataset(passInputs, target, n)` (G-buffer features + reference captures).
- [ ] R7 [exp-neural]: Experiment `neural-taa`: a tiny net choosing the TAA history blend/clip per pixel from local features, against the M07 TAA baseline (the TGSR 2.0 idea).
- [ ] R8 [exp-neural]: Experiment `neural-radiance-cache`: online-trained MLP caching indirect radiance, queried at the GI ray's first or second hit, against M09 GI and its reference.
- [ ] R9 [exp-neural]: Experiment `neural-textures`: a material atlas compressed to latent grids + an MLP decoded in the G-buffer pass, against BC/ASTC-equivalent memory and quality.
- [ ] R10 [exp-neural]: Each experiment states its per-pixel budget up front; the lab report flags it when over.

## Verification (built right)
- [ ] V1: WGSL inference matches PyTorch on 10k test vectors: max abs error ≤ 1e-4 (f32), ≤ 1e-2 (f16).
- [ ] V2: On-GPU backward pass matches finite differences on a 2-layer net (relative error ≤ 1e-2).
- [ ] V3: On-GPU training of a 2D image fit (hash grid + MLP) reaches PSNR ≥ 30 dB within 2,000 steps, matching the PyTorch result within 1 dB.
- [ ] V4: `pnpm lab neural-taa --scene bricks-1m`: cost ≤ 0.3 ms at 1080p (Desktop-mid budget, dev profile), with the quality metric recorded against the baseline.

## Validation (built the right thing)
- [ ] VA1: Owner reviews each experiment's lab report and decides which, if any, graduate. A negative result written in the research note counts as done.

## Log
- 2026-12-16: Record created.
