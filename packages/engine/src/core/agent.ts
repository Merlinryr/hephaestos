// Dev-only agent API on globalThis.__heph. Lanes add namespaces with registerAgentApi from their own folders.
import type { Engine } from './engine'
import { logs } from './log'

type Fns = Record<string, (...args: never[]) => unknown>

declare global {
  // eslint-disable-next-line vars-on-top
  var __heph: Record<string, unknown> | undefined
}

const api: Record<string, unknown> = {}

export function registerAgentApi(namespace: string, fns: Fns): void {
  if (namespace in api)
    throw new Error(`__heph.${namespace} is already registered`)
  api[namespace] = fns
  globalThis.__heph = api
}

export function installAgentApi(engine: Engine): void {
  Object.assign(api, {
    state: () => ({ status: engine.status, version: engine.version }),
    // Renders in the same task as toDataURL, or the WebGPU canvas reads back blank.
    capture: (name = 'canvas') => {
      if (name !== 'canvas')
        throw new Error(`unknown capture target ${name}`)
      engine.render()
      return engine.canvas.toDataURL('image/png')
    },
    log: () => [
      ...logs(),
    ],
    // shortcut: gpuMs is submit→onSubmittedWorkDone, replace with timestamp queries in M04.
    frames: async (n = 300) => {
      const { device } = engine
      if (!device)
        throw new Error(`engine is ${engine.status}`)
      engine.pause()
      const out: { cpuMs: number, gpuMs: number }[] = []
      for (let i = 0; i < n; i++) {
        const t0 = performance.now()
        engine.render()
        const t1 = performance.now()
        await device.queue.onSubmittedWorkDone()
        out.push({ cpuMs: t1 - t0, gpuMs: performance.now() - t1 })
      }
      engine.resume()
      return out
    },
  })
  globalThis.__heph = api
}
