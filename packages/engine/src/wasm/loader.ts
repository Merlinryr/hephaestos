export interface HephExports {
  memory: WebAssembly.Memory
  heph_alloc: (size: number, align: number) => number
  heph_free: (ptr: number, size: number, align: number) => void
  heph_version: () => number
  heph_debug_transform: (ptr: number) => void
}

let compiled: Promise<WebAssembly.Module> | undefined

/** Compiles once. Post the module to workers; they call instantiateWasm with it. */
export function compileWasm(source?: Response | PromiseLike<Response>): Promise<WebAssembly.Module> {
  return compiled ??= WebAssembly.compileStreaming(source ?? fetch(new URL('./heph.wasm', import.meta.url)))
}

export async function instantiateWasm(module?: WebAssembly.Module): Promise<HephExports> {
  const instance = await WebAssembly.instantiate(module ?? await compileWasm(), {})
  return instance.exports as unknown as HephExports
}
