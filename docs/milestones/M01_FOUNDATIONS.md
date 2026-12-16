# M01: Foundations and contracts

**State:** In progress
**Goal:** A buildable, testable empty engine whose layout, conventions, shared structs and check commands are frozen, so later lanes can work in parallel without touching each other.

## Relations
- Depends on: none
- Enables: [M02](M02_GPU_CORE.md), [M03](M03_RUST_CORE.md)
- Decisions: [architecture note](../research/2026-12-16_HEPHAESTOS_ARCHITECTURE.md) D1–D10, §3, §4

## Requirements
Single agent (`lead`), sequential. No parallel lanes in this milestone.

- [x] R1 [lead]: pnpm workspace with `apps/playground` and `packages/engine`, plus Cargo crate `crates/heph`. Directory tree exactly as architecture §4, each folder with an `index.ts` (TS) or `mod.rs` (Rust).
- [x] R2 [lead]: TypeScript strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ESM only, `@antfu/eslint-config`. Engine has zero runtime dependencies.
- [x] R3 [lead]: `crates/heph` builds to `wasm32-unknown-unknown` with `opt-level="z"`, `lto`, `panic="abort"`, `codegen-units=1`, then `wasm-opt -Oz`. No wasm-bindgen. Exports `heph_alloc(size, align) -> ptr`, `heph_free(ptr, size, align)` and `heph_version() -> u32`.
- [x] R4 [lead]: `packages/engine/src/wasm/loader.ts` compiles the module once with `compileStreaming` and hands it to workers (used by the M03 job pool).
- [x] R5 [lead]: `schema/layouts.json` + `tools/gen-layouts.mjs` emit Rust `#[repr(C)]` structs, TS offset/size constants with typed accessors, and WGSL structs. Starting schema: `Transform` (pos f32x3, scale f32, rot quat f32x4), `InstanceGpu` (model f32x4x3, mesh u32, material u32, flags u32, id u32), `FrameUniforms` (view, proj, viewProj, invViewProj, prevViewProj, camPos, time, frame, jitter, renderSize, outputSize). The generator asserts WGSL alignment rules (vec3 = 16 bytes).
- [x] R6 [lead]: `tools/serve.mjs` starts Vite on :8080 programmatically with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, so `.claude/launch.json` `web` works unchanged. Cross-origin isolation gives 5 µs `performance.now()` for the CPU profiler instead of 100 µs.
- [x] R7 [lead]: Playground shows a WebGPU support check. When unsupported it shows one message naming the browser requirements (architecture §1), with no crash.
- [x] R8 [lead]: `pnpm check`, `pnpm test:gpu`, `pnpm bench`, `pnpm size` exist as specified in ROADMAP "Commands". `test:gpu` and `bench` run a placeholder clear-color scene.
- [x] R9 [lead]: `tools/golden.mjs` runs Playwright headless Chromium with WebGPU (`--enable-unsafe-webgpu`; SwiftShader adapter via `--use-webgpu-adapter=swiftshader` for goldens, real adapter for bench). Diffs with a per-scene tolerance and writes `tests/golden/out/<scene>.{png,diff.png}`. `--update` rewrites references (lead/verifier only).
- [x] R10 [lead]: `--caps=min` flag for `test:gpu`: the engine requests no optional features and the default limits only, to exercise every fallback.
- [x] R11 [lead]: Conventions from architecture §3 written as constants in `packages/engine/src/gpu/conventions.ts` (depth format, clear, compare, HDR format, bind group indices). Code reads these constants and never repeats the literals.
- [x] R12 [lead]: CI-ready script `pnpm verify` = check + size + test:gpu. Runs on Windows (Linux dropped by the owner, 2026-12-16).
- [x] R13 [lead]: Agent API skeleton in `packages/engine/src/core/agent.ts` (dev only): `globalThis.__heph` with `state()`, `capture(name?)`, `log()`, and `registerAgentApi(namespace, fns)` so each lane adds its own namespace from its own folder. Later milestones extend it; none edits `agent.ts`.
- [x] R14 [lead]: `tools/bench.mjs` profiles in `bench/profiles.json`: `dev` (this machine, budget factor vs. Desktop-mid, measured once by the owner) plus the A3 devices. Launches Chromium with `--enable-webgpu-developer-features` so timestamp queries are not quantized to 100 µs.

## Verification (built right)
- [x] V1: `pnpm install && pnpm check` → exit 0 on a fresh clone.
- [x] V2: `node tools/gen-layouts.mjs && git diff --exit-code` → no diff (generated files committed and current).
- [x] V3: A Vitest test reads `Transform` written by Rust through the `layout.gen.ts` accessors and matches the values exactly.
- [x] V4: `pnpm test:gpu` → clear-color golden passes; with a deliberately wrong color, it fails and writes a diff PNG.
- [x] V5: `pnpm size` → prints engine and wasm gzip sizes, all under budget. Empty wasm ≤ 10 KB gz.
- [x] V6: Launch config `web` → page on :8080, `crossOriginIsolated === true` and `__heph.state().status === 'running'`.
- [x] V7: Chromium with no WebGPU adapter (`--disable-gpu`; `--disable-features=WebGPU` no longer disables it) → the unsupported message renders and there are no console errors.
- [x] V8: `__heph.state()` returns `{ status, version }` as JSON; `__heph.capture()` returns a PNG data URL of the canvas.

## Validation (built the right thing)
- [ ] VA1: Owner clones fresh, runs the four commands, and judges the setup lightweight (no tool they would remove).
- [ ] VA2: A fresh agent given only ROADMAP + this record + the architecture note adds a dummy struct to the schema end to end without asking anything.

## Log
- 2026-12-16: Record created.
- 2026-12-16 [lead]: R1–R14 built. R12: Windows only, Linux dropped by the owner. `pnpm verify` exit 0: Vitest 1/1, cargo test 1/1, size core 2.5 KB / debug 0.43 KB / wasm 6.06 KB gz, golden `clear` mad 0.000% (full and `--caps=min`). Wrong clear color → exit 1, mad 40%, `out/clear.diff.png` written. V1 on a fresh copy of the tree: install + check exit 0 in 35 s. V6/V8 via launch `web`: `crossOriginIsolated` true, `{"status":"running","version":1}`, capture = PNG data URL, no console errors. V7: `--disable-gpu` and a missing `navigator.gpu` both show the message with no console errors. V2 after commit 0d93d73: `node tools/gen-layouts.mjs && git diff --exit-code` exit 0.
- 2026-12-16 [lead] notes for later lanes:
  - Prerequisites: Node ≥ 24.2 (`import.meta.main`), Rust stable + `wasm32-unknown-unknown`, `wasm-opt` (binaryen) on PATH, `pnpm exec playwright install chromium`. `pnpm install` builds the wasm (`prepare`).
  - Dev dependencies (engine has none at runtime): typescript 6.0.3 Apache-2.0, vite 8.4.4 MIT, vitest 5.1.2 MIT, eslint 10.17.0 MIT, @antfu/eslint-config 10.0.0 MIT, @webgpu/types 0.1.74 BSD-3-Clause, @types/node 26.6.12 MIT, playwright 1.64.0 Apache-2.0.
  - Golden boot log shows `adapter google/swiftshader`; bench shows the real adapter (here `nvidia/lovelace`).
  - Playwright pinned to 1.64.0 (Chromium 1248); GPU tests use full Chromium (`channel: 'chromium'`): the headless shell gives no adapter. SwiftShader also needs `--enable-unsafe-swiftshader`, and WebGPU needs a localhost page (secure context).
  - TypeScript pinned to 6.0.3: typescript-eslint does not support TS 7 yet.
  - Extra wasm export `heph_debug_transform(ptr)` writes a fixed `Transform` for V3.
  - `InstanceGpu.model` is WGSL `mat3x4f` (48 bytes): the three rows of the affine stored as columns; in WGSL `(vec4(p, 1.0) * model)` gives the world position.
  - `pnpm bench` gpu time is submit→`onSubmittedWorkDone`, a placeholder until M04 timestamp queries. `dev` factor in `bench/profiles.json` is null (not gated) until the owner measures it. Clear scene on this machine: cpu 0.145 ms, gpu 4.255 ms median.
  - `pnpm size` bundles without Vite lib mode, which would inline the wasm as base64.
- 2026-12-16: M05 extended `core/agent.ts` once, with the owner's approval: `registerAgentApi` takes a bare function, and `registerAgentState` and `registerCapture` let lanes extend `state()` and `capture(name)`. Lanes use these instead of editing `agent.ts`.
- 2026-12-16 re-verification on `main` (6f020af, M01–M03 merged): `pnpm verify` exit 0 (14 Vitest, 3 cargo; size core 10.97, debug 3.35, wasm 6.92 KB gz); `test:gpu` full, `--caps=min` and `--lose` exit 0, mad 0.000%; `gen-layouts` + `git diff --exit-code` exit 0. Headless Chromium: `crossOriginIsolated` true, `state()` `{"status":"running","version":1}`, `capture()` a PNG data URL; `--disable-gpu` shows the unsupported message, status `error`, no console errors. V4's wrong-color case not re-run. Still open: VA1, VA2.
