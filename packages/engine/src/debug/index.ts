import { registerShaders } from '../gpu/shader'

registerShaders(import.meta.glob<string>('../../shaders/debug/**/*.wgsl', {
  query: '?raw',
  import: 'default',
  eager: true,
}))

export * from './basic'
export * from './bench'
export * from './controls'
export * from './culled-bounds'
export * from './draw'
export * from './gizmo'
export * from './grid'
export * from './pick'
export * from './primitives'
export * from './readback'
export * from './sample-pass'
export * from './smoke'
export * from './solids'
export * from './stats'
export * from './toolkit'
export * from './views'
export * from './wireframe'
