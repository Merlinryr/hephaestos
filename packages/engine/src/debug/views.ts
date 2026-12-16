import type { Pass } from '../graph'
import type { SceneGpu } from '../scene/gpu'
import { HDR_FORMAT } from '../gpu'
import { createSamplePass } from './sample-pass'
import { createDebugSolids } from './solids'
import { createWireframe } from './wireframe'

const SHADER = 'debug/view.wgsl'

function visualize(mode: string, fragment: string): Pass {
  return createSamplePass({
    name: `view.${mode}`,
    shader: SHADER,
    vertex: 'fullscreen',
    fragment,
    sources: ['depth'],
    sampleTypes: { depth: 'unfilterable-float' },
    target: 'hdr',
    format: HDR_FORMAT,
  })
}

/** R9: each view mode is the passes that overwrite `hdr`. 'lit' adds none and keeps the display pass; the others are shown by `present`. */
export const VIEW_MODES: Record<string, (world: SceneGpu) => Pass[]> = {
  lit: () => [],
  normals: () => [
    visualize('normals', 'normalsView'),
  ],
  depth: () => [
    visualize('depth', 'depthView'),
  ],
  overdraw: world => [
    createDebugSolids(world, undefined, 'overdraw'),
  ],
  wireframe: world => [
    createWireframe(world, 'only'),
  ],
}

/** Later milestones add their modes here (albedo, roughness, lod, hzb-mip…). */
export function registerViewMode(name: string, make: (world: SceneGpu) => Pass[]): void {
  VIEW_MODES[name] = make
}

/** hdr → canvas, sRGB encode only: view modes show their values as written. */
export function createPresent(): Pass {
  return createSamplePass({
    name: 'debug.present',
    shader: SHADER,
    vertex: 'fullscreen',
    fragment: 'present',
    sources: ['hdr'],
  })
}
