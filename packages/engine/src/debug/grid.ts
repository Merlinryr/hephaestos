import type { Pass } from '../graph'
import { HDR_FORMAT } from '../gpu'
import { createSamplePass } from './sample-pass'

/** R3: the infinite ground grid, blended over `hdr`, hidden behind scene `depth`. */
export function createGrid(): Pass {
  return createSamplePass({
    name: 'debug.grid',
    shader: 'debug/grid.wgsl',
    vertex: 'fullscreen',
    fragment: 'grid',
    sources: ['depth'],
    sampleTypes: { depth: 'unfilterable-float' },
    target: 'hdr',
    format: HDR_FORMAT,
    blend: {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    },
  })
}
