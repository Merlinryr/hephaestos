// Dev-only agent API on globalThis.__heph. Lanes add namespaces with registerAgentApi from their own folders.
import type { Gpu } from '../gpu/device'
import type { Engine } from './engine'
import { timestampResolution } from '../gpu/probe'
import { isTier, TIERS } from '../gpu/tier'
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
  const gpu = (): Gpu => {
    if (!engine.gpu || engine.status === 'lost' || engine.status === 'error')
      throw new Error(`engine is ${engine.status}`)
    return engine.gpu
  }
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
      const { device } = gpu()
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
    gpu: {
      caps: async () => {
        const { caps, tier } = gpu()
        return {
          ...caps,
          features: [...caps.features],
          wgsl: [...caps.wgsl],
          tier,
          timestampNs: await timestampResolution(gpu()),
        }
      },
      // Resolves once the engine has seen the loss (status 'lost'); it then restores to 'running'.
      loseDevice: async () => {
        const { device } = gpu()
        device.destroy()
        await device.lost
      },
      tier: async (name?: string) => {
        if (name !== undefined) {
          if (!isTier(name))
            throw new Error(`unknown tier ${name}, expected ${TIERS.join(' | ')}`)
          await engine.setTier(name)
        }
        return gpu().tier
      },
    },
  })
  globalThis.__heph = api
}
