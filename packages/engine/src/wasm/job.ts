import type { HephExports } from './loader'

const HEADER = 16

/** Runs `job_<name>` on one wasm instance: copy in, call, copy the payload out, free both. */
export function runJob(wasm: HephExports, name: string, input: ArrayBuffer): ArrayBuffer {
  const job = (wasm as unknown as Record<string, unknown>)[`job_${name}`]
  if (typeof job !== 'function')
    throw new TypeError(`unknown job ${name}`)
  const len = input.byteLength
  const inPtr = len
    ? wasm.heph_alloc(len, 16)
    : 0
  new Uint8Array(wasm.memory.buffer, inPtr, len).set(new Uint8Array(input))
  const out = job(inPtr, len) as number
  wasm.heph_free(inPtr, len, 16)
  if (!out)
    throw new Error(`job ${name} rejected its input`)
  const size = new DataView(wasm.memory.buffer).getUint32(out, true)
  const output = wasm.memory.buffer.slice(out + HEADER, out + HEADER + size)
  wasm.heph_free(out, HEADER + size, 16)
  return output
}
