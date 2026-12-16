import { compileWasm } from './loader'

export interface Jobs {
  size: number
  /** Transfers `input` to a worker; the result comes back by transfer too. */
  run: (name: string, input: ArrayBuffer) => Promise<ArrayBuffer>
  terminate: () => void
}

export function createJobs(size = Math.min(4, Math.max(1, navigator.hardwareConcurrency - 1))): Jobs {
  const pending = new Map<number, { resolve: (b: ArrayBuffer) => void, reject: (e: Error) => void }>()
  let next = 0
  const workers = Array.from({ length: size }, () => {
    const w = new Worker(new URL('./job.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }) => {
      const p = pending.get(data.id)
      pending.delete(data.id)
      if (data.error)
        p?.reject(new Error(data.error))
      else
        p?.resolve(data.output)
    }
    return w
  })
  const ready = compileWasm().then(module => workers.forEach(w => w.postMessage(module)))
  return {
    size,
    async run(name, input) {
      await ready
      const id = next++
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject })
        // shortcut: round-robin, not least-busy; switch to a queue when jobs vary a lot in length.
        workers[id % size]!.postMessage({ id, name, input }, [input])
      })
    },
    terminate: () => workers.forEach(w => w.terminate()),
  }
}
