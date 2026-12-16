import { createEngine, createSmoke, isTier } from '@heph/engine'
import { notice } from './components/atoms/notice'

const MODULES = { smoke: createSmoke }

interface Scene {
  clear: [number, number, number, number]
  modules?: (keyof typeof MODULES)[]
}

// Architecture §1.
const UNSUPPORTED = 'Hephaestos needs WebGPU: Chrome or Edge 113+ (Android 12+ from 121), Safari 26, or Firefox 141+ on Windows / 145+ on Apple-silicon macOS.'

const scenes = import.meta.glob<Scene>('../scenes/*.json', { eager: true, import: 'default' })
const params = new URLSearchParams(location.search)
const name = params.get('scene') ?? 'clear'
const scene = scenes[`../scenes/${name}.json`]
const tier = params.get('tier')
const canvas = document.querySelector('canvas')!

if (!scene) {
  notice(`Unknown scene "${name}".`)
}
else {
  const engine = await createEngine(canvas, {
    caps: params.get('caps') === 'min'
      ? 'min'
      : 'full',
    ...(isTier(tier) && { tier }),
    clear: scene.clear,
    modules: (scene.modules ?? []).map(m => MODULES[m]()),
  })
  if (import.meta.env.DEV)
    (await import('@heph/engine/agent')).installAgentApi(engine)
  if (engine.reason === 'webgpu-unsupported')
    notice(UNSUPPORTED)
  else if (engine.status === 'error')
    notice(`Engine error: ${engine.reason}`)
}
