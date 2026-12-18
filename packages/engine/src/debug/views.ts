import type { Pass } from '../graph'
import type { SceneGpu } from '../scene/gpu'
import type { Sun } from './solids'
import { HDR_FORMAT } from '../gpu'
import { createCascadeFrusta } from './cascades'
import { createSamplePass } from './sample-pass'
import { createDebugSolids, DEFAULT_SUN } from './solids'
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

/** M06 R9: the frame culls, so debug draws can use its lists. */
export const culls = (content: Pass[]): boolean => content.some(p => p.name === 'geometry.late')

/** M06 R12: the G-buffer into `hdr`, lit as debug.solids (until M07) or as its normals. */
export function createGbufferView(fragment: 'lit' | 'normals', sun: Sun = DEFAULT_SUN): Pass {
  const { direction: [x, y, z], intensity } = sun
  return createSamplePass({
    name: fragment === 'lit'
      ? 'debug.deferred'
      : 'view.normals',
    shader: 'debug/gbuffer.wgsl',
    vertex: 'fullscreen',
    fragment,
    sources: ['gbuffer.albedo', 'gbuffer.normal', 'depth'],
    sampleTypes: { 'gbuffer.normal': 'uint', 'depth': 'unfilterable-float' },
    target: 'hdr',
    format: HDR_FORMAT,
    resources: {
      hdr: { format: HDR_FORMAT, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING },
    },
    defines: { SUN: `vec4f(${x}, ${y}, ${z}, ${intensity})` },
  })
}

/** R9: each view mode is the passes that overwrite `hdr`. 'lit' adds none and keeps the display pass; the others are shown by `present`. */
export const VIEW_MODES: Record<string, (world: SceneGpu, content: Pass[]) => Pass[]> = {
  'lit': () => [],
  ...Object.fromEntries([
    'albedo',
    'material',
    'velocity',
    'roughness',
    'shadow',
    'ao',
    'gi',
    'gi-samples',
    'cascades',
  ].map(mode => [
    mode,
    (_: SceneGpu, content: Pass[]) => {
      const source = ({
        'shadow': 'sun.visibility',
        'cascades': 'sun.visibility',
        'velocity': 'gbuffer.velocity',
        'albedo': 'gbuffer.albedo',
        'ao': 'ao',
        'gi': 'gi.diffuse',
        'gi-samples': 'gi.diffuse',
      })[mode] ?? 'gbuffer.normal'
      if (!content.some(p => p.writes.includes(source)))
        return []
      const pass = createSamplePass({
        name: `view.${mode}`,
        shader: 'debug/inspect.wgsl',
        vertex: 'fullscreen',
        fragment: ({ 'ao': 'shadow', 'gi-samples': 'samples' })[mode] ?? mode,
        sources: [source],
        sampleTypes: {
          [source]: source === 'gbuffer.normal'
            ? 'uint'
            : 'float',
        },
        target: 'hdr',
        format: HDR_FORMAT,
        defines: { INTEGER: source === 'gbuffer.normal' },
      })
      if (source === 'gi.diffuse')
        pass.low = null
      return [
        pass,
        ...(mode === 'cascades'
          ? [
              createCascadeFrusta(),
            ]
          : []),
      ]
    },
  ])),
  // From the G-buffer when the frame writes one (M06 R12), else from depth.
  'normals': (_, content) => [
    content.some(p => p.writes.includes('gbuffer.normal'))
      ? createGbufferView('normals')
      : visualize('normals', 'normalsView'),
  ],
  'depth': () => [
    visualize('depth', 'depthView'),
  ],
  'overdraw': world => [
    createDebugSolids(world, undefined, 'overdraw'),
  ],
  'wireframe': (world, content) => [
    createWireframe(world, 'only', culls(content)),
  ],
  // M06 R9: the drawn instances coloured by LOD, and HZB mip 3 (a texel per 16 render pixels) as depth.
  'lod': (world, content) => [
    createWireframe(world, 'lod', culls(content)),
  ],
  'hzb-mip': () => [
    createSamplePass({
      name: 'view.hzb-mip',
      shader: SHADER,
      vertex: 'fullscreen',
      fragment: 'hzbView',
      sources: ['hzb'],
      sampleTypes: { hzb: 'unfilterable-float' },
      target: 'hdr',
      format: HDR_FORMAT,
    }),
  ],
}

/** Later milestones add their modes here (albedo, roughness, lod, hzb-mip…). */
export function registerViewMode(name: string, make: (world: SceneGpu, content: Pass[]) => Pass[]): void {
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
