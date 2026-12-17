import type { Pass } from '../graph'
import { HDR_FORMAT } from '../gpu'
import { createSamplePass } from './sample-pass'

const SHADER = 'debug/basic.wgsl'

/** graph-basic render step: a triangle spinning with `frame.time`, textured by `smoke.gradient`, into `hdr`. */
export function createBasicDraw(): Pass {
  return createSamplePass({
    name: 'basic.draw',
    shader: SHADER,
    vertex: 'triangle',
    fragment: 'shade',
    sources: ['smoke.gradient'],
    target: 'hdr',
    format: HDR_FORMAT,
    clear: [0.02, 0.02, 0.03, 1],
    resources: {
      hdr: { format: HDR_FORMAT, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING },
    },
  })
}

/** graph-basic post step: tonemaps `hdr` to the canvas. */
export function createBasicPost(): Pass {
  return createSamplePass({
    name: 'basic.post',
    shader: SHADER,
    vertex: 'fullscreen',
    fragment: 'post',
    sources: ['hdr'],
  })
}

/** graph-history step: blends `hdr` into last frame's `trail.history` and writes this frame's. */
export function createBasicTrail(): Pass {
  return createSamplePass({
    name: 'basic.trail',
    shader: 'debug/trail.wgsl',
    vertex: 'fullscreen',
    fragment: 'blend',
    sources: ['hdr', 'trail.history'],
    target: 'trail.history',
    format: HDR_FORMAT,
    resources: {
      'trail.history': { format: HDR_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, lifetime: 'history' },
    },
  })
}

/** graph-history post step: tonemaps the trail (last frame's, as history reads are) to the canvas. */
export function createTrailPost(): Pass {
  return createSamplePass({
    name: 'trail.post',
    shader: SHADER,
    vertex: 'fullscreen',
    fragment: 'post',
    sources: ['trail.history'],
  })
}
