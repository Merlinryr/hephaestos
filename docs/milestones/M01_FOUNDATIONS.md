# M01: Foundations and contracts

**State:** Planned
**Goal:** A buildable, testable empty engine whose layout, conventions, shared structs and check commands are frozen, so later lanes can work in parallel without touching each other.

## Relations
- Depends on: none
- Enables: [M02](M02_GPU_CORE.md), [M03](M03_RUST_CORE.md)
- Decisions: [architecture note](../research/2026-12-16_HEPHAESTOS_ARCHITECTURE.md) D1–D10, §3, §4

## Requirements
Single agent (`lead`), sequential. No parallel lanes in this milestone.

- [ ] R1 [lead]: pnpm workspace with `apps/playground` and `packages/engine`, plus Cargo crate `crates/heph`. Directory tree exactly as architecture §4, each folder with an `index.ts` (TS) or `mod.rs` (Rust).
- [ ] R2 [lead]: TypeScript strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ESM only, `@antfu/eslint-config`. Engine has zero runtime dependencies.
- [ ] R3 [lead]: `crates/heph` builds to `wasm32-unknown-unknown` with `opt-level="z"`, `lto`, `panic="abort"`, `codegen-units=1`, then `wasm-opt -Oz`. No wasm-bindgen. Exports `heph_alloc(size, align) -> ptr`, `heph_free(ptr, size, align)` and `heph_version() -> u32`.
- [ ] R4 [lead]: `packages/engine/src/wasm/loader.ts` instantiates the module with `instantiateStreaming` and exposes `mem()`, which returns fresh typed-array views when `memory.buffer` changed.
- [ ] R5 [lead]: `schema/layouts.json` + `tools/gen-layouts.mjs` emit Rust `#[repr(C)]` structs, TS offset/size constants with typed accessors, and WGSL structs. Starting schema: `Transform` (pos f32x3, scale f32, rot quat f32x4), `InstanceGpu` (model f32x4x3, mesh u32, material u32, flags u32, id u32), `FrameUniforms` (view, proj, viewProj, invViewProj, prevViewProj, camPos, time, frame, jitter, renderSize, outputSize). The generator asserts WGSL alignment rules (vec3 = 16 bytes).
- [ ] R6 [lead]: `tools/serve.mjs` starts Vite on :8080 programmatically with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, so `.claude/launch.json` `web` works unchanged. Cross-origin isolation gives 5 µs `performance.now()` for the CPU profiler instead of 100 µs.
- [ ] R7 [lead]: Playground shows a WebGPU support check. When unsupported it shows one message naming the browser requirements (architecture §1), with no crash.
- [ ] R8 [lead]: `pnpm check`, `pnpm test:gpu`, `pnpm bench`, `pnpm size` exist as specified in ROADMAP "Commands". `test:gpu` and `bench` run a placeholder clear-color scene.
- [ ] R9 [lead]: `tools/golden.mjs` runs Playwright headless Chromium with WebGPU (`--enable-unsafe-webgpu`; SwiftShader adapter via `--use-webgpu-adapter=swiftshader` for goldens, real adapter for bench). Diffs with a per-scene tolerance and writes `tests/golden/out/<scene>.{png,diff.png}`. `--update` rewrites references (lead/verifier only).
- [ ] R10 [lead]: `--caps=min` flag for `test:gpu`: the engine requests no optional features and the default limits only, to exercise every fallback.
- [ ] R11 [lead]: Conventions from architecture §3 written as constants in `packages/engine/src/gpu/conventions.ts` (depth format, clear, compare, HDR format, bind group indices). Code reads these constants and never repeats the literals.
- [ ] R12 [lead]: CI-ready script `pnpm verify` = check + size + test:gpu. Runs on Windows and Linux.
- [ ] R13 [lead]: Agent API skeleton in `packages/engine/src/core/agent.ts` (dev only): `globalThis.__heph` with `state()`, `capture(name?)`, `log()`, and `registerAgentApi(namespace, fns)` so each lane adds its own namespace from its own folder. Later milestones extend it; none edits `agent.ts`.
- [ ] R14 [lead]: `tools/bench.mjs` profiles in `bench/profiles.json`: `dev` (this machine, budget factor vs. Desktop-mid, measured once by the owner) plus the A3 devices. Launches Chromium with `--enable-webgpu-developer-features` so timestamp queries are not quantized to 100 µs.

## Verification (built right)
- [ ] V1: `pnpm install && pnpm check` → exit 0 on a fresh clone.
- [ ] V2: `node tools/gen-layouts.mjs && git diff --exit-code` → no diff (generated files committed and current).
- [ ] V3: A Vitest test reads `Transform` written by Rust through the `layout.gen.ts` accessors and matches the values exactly.
- [ ] V4: `pnpm test:gpu` → clear-color golden passes; with a deliberately wrong color, it fails and writes a diff PNG.
- [ ] V5: `pnpm size` → prints engine and wasm gzip sizes, all under budget. Empty wasm ≤ 10 KB gz.
- [ ] V6: Launch config `web` → page on :8080, `crossOriginIsolated === true` and `__heph.state().status === 'running'`.
- [ ] V7: Chromium with WebGPU disabled (`--disable-features=WebGPU`) → the unsupported message renders and there are no console errors.
- [ ] V8: `__heph.state()` returns `{ status, version }` as JSON; `__heph.capture()` returns a PNG data URL of the canvas.

## Validation (built the right thing)
- [ ] VA1: Owner clones fresh, runs the four commands, and judges the setup lightweight (no tool they would remove).
- [ ] VA2: A fresh agent given only ROADMAP + this record + the architecture note adds a dummy struct to the schema end to end without asking anything.

## Log
- 2026-12-16: Record created.
