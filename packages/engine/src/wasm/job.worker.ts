import type { HephExports } from './loader'
import { runJob } from './job'
import { instantiateWasm } from './loader'

// First message: the compiled module. Then `{ id, name, input }`, answered with `{ id, output }` or `{ id, error }`.
let wasm: Promise<HephExports> | undefined
globalThis.onmessage = async ({ data }: MessageEvent) => {
  if (data instanceof WebAssembly.Module) {
    wasm = instantiateWasm(data)
    return
  }
  const { id, name, input } = data
  try {
    const output = runJob(await wasm!, name, input)
    globalThis.postMessage({ id, output }, {
      transfer: [output],
    })
  }
  catch (e) {
    globalThis.postMessage({
      id,
      error: String(e),
    })
  }
}
