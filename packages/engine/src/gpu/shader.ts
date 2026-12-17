import type { Gpu } from './device'
import type { Defines } from './preprocess'
import { log } from '../core/log'
import { memo } from '../utils/memo'
import { label } from './conventions'
import { mapMessages, preprocess } from './preprocess'

const ROOT = '../../shaders/'
function byPath(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).map(([path, code]) => [
    path.slice(ROOT.length),
    code,
  ]))
}

/** Base shaders, keyed by path from there (`shared/math.wgsl`). */
export const SHADERS: Record<string, string> = byPath(import.meta.glob<string>([
  '../../shaders/**/*.wgsl',
  '!../../shaders/debug/**',
  '!../../shaders/experiments/**',
  '!../../shaders/shading/**',
  '!../../shaders/post/**',
  '!../../shaders/shadows/**',
], { query: '?raw', import: 'default', eager: true }))

/** A lazy chunk adds its own shaders (a glob from `src/<folder>/`, so paths also start with `../../shaders/`). */
export function registerShaders(files: Record<string, string>): void {
  Object.assign(SHADERS, byPath(files))
}

export function gpuDefines({ caps, tier }: Gpu): Defines {
  return {
    HAS_F16: caps.features.has('shader-f16'),
    HAS_SUBGROUPS: caps.features.has('subgroups'),
    HAS_FIRST_INSTANCE: caps.features.has('indirect-first-instance'),
    [`TIER_${tier.toUpperCase()}`]: true,
  }
}

const modules = new WeakMap<GPUDevice, Map<string, Promise<GPUShaderModule>>>()

/** Compiles `id` with `defines`; rejects with compiler errors mapped to `file:line`. */
export function shaderModule({ device }: Gpu, id: string, defines: Defines): Promise<GPUShaderModule> {
  return memo(modules, device, `${id}${JSON.stringify(defines)}`, async () => {
    const { code, map } = preprocess(id, SHADERS, defines)
    const module = device.createShaderModule({
      label: label('shader', id),
      code,
    })
    const { messages } = await module.getCompilationInfo()
    const errors = messages.filter(m => m.type === 'error')
    if (errors.length)
      throw new Error(`shader ${id}:\n${mapMessages(errors, map).join('\n')}`)
    if (import.meta.env.DEV)
      mapMessages(messages, map).forEach(m => log(`shader ${id}: ${m}`))
    return module
  })
}
