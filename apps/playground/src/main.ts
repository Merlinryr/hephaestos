import type { Pass } from '@heph/engine'
import { createBasicDraw, createBasicPost, createBasicTrail, createEngine, createLoad, createNoop, createSamplePass, createSmokeBlit, createSmokeFill, createTrailPost, HDR_FORMAT, isTier } from '@heph/engine'
import { notice } from './components/atoms/notice'

const params = new URLSearchParams(location.search)

// The app composes its frame (architecture §3b): any subset, in frame order.
const PASSES = {
  'smoke.fill': createSmokeFill,
  'smoke.blit': createSmokeBlit,
  'basic.draw': createBasicDraw,
  'basic.post': createBasicPost,
  'basic.trail': createBasicTrail,
  'trail.post': createTrailPost,
  'debug.vignette': () => createSamplePass({
    name: 'debug.vignette',
    shader: 'debug/vignette.wgsl',
    vertex: 'fullscreen',
    fragment: 'vignette',
    sources: ['hdr'],
    target: 'hdr',
    format: HDR_FORMAT,
  }),
  'post.grade': () => createSamplePass({
    name: 'post.grade',
    shader: 'post/grade.wgsl',
    vertex: 'fullscreen',
    fragment: 'grade',
    sources: ['hdr'],
    target: 'hdr',
    format: HDR_FORMAT,
  }),
  'debug.load': () => createLoad(+(params.get('load') ?? 330)),
  'noop×20': () => Array.from({ length: 20 }, (_, i) => createNoop(i)),
} satisfies Record<string, () => Pass | Pass[]>

interface Scene {
  clear: [number, number, number, number]
  passes?: (keyof typeof PASSES)[]
}

// Architecture §1.
const UNSUPPORTED = 'Hephaestos needs WebGPU: Chrome or Edge 113+ (Android 12+ from 121), Safari 26, or Firefox 141+ on Windows / 145+ on Apple-silicon macOS.'

const scenes = import.meta.glob<Scene>('../scenes/*.json', { eager: true, import: 'default' })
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
    passes: (scene.passes ?? []).flatMap(p => PASSES[p]()),
    onStop: (status, reason) => status === 'error' && notice(reason === 'webgpu-unsupported'
      ? UNSUPPORTED
      : `Engine error: ${reason}`),
  })
  if (import.meta.env.DEV)
    (await import('@heph/engine/agent')).installAgentApi(engine)
}
