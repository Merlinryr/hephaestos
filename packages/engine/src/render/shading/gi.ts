import type { Pass, TextureDecl } from '../../graph'
import { kernel } from '../kernel'

export function screenGI(usage: number): Pass[] {
  const full: TextureDecl = { format: 'rgba16float', usage }
  const half: TextureDecl = { ...full, scale: 0.5 }
  const ray: TextureDecl = { ...full, scale: 0.25 }
  const inputs = {
    'environment': 'buffer',
    'depth': 'depth',
    'gbuffer.normal': 'uint',
    'gi.surface': 'uint',
  } as const
  return [
    kernel('gi.trace', 'shading/gi-trace.wgsl', {
      ...inputs,
      'lighting.history': 'float',
    }, { 'gi.red': ray, 'gi.green': ray, 'gi.blue': ray }, {}, 'quarter'),
    kernel('gi.gather', 'shading/gi-gather.wgsl', {
      ...inputs,
      'gi.red': 'float',
      'gi.green': 'float',
      'gi.blue': 'float',
      'gi.history': 'float',
      'ao.half': 'float',
    }, { 'gi.accumulated': half }, {}, 'half'),
    kernel('gi.blur', 'shading/gi-blur.wgsl', {
      'gi.accumulated': 'float',
      'ao.half': 'float',
    }, {
      'gi.filtered': half,
      'gi.history': { ...half, lifetime: 'history' },
    }, {}, 'half'),
    kernel('gi.upsample', 'shading/gi-upsample.wgsl', {
      'environment': 'buffer',
      'depth': 'depth',
      'gbuffer.normal': 'uint',
      'gi.filtered': 'float',
      'ao.half': 'float',
      'ao': 'float',
    }, {
      'gi.diffuse': full,
      'gi.surface': { format: 'r32uint', usage, lifetime: 'history' },
    }),
  ].map(pass => ({ ...pass, low: null }))
}
