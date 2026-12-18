import type { Tier } from './tier'
import { log } from '../core/log'
import { label } from './conventions'
import { resolveTier } from './tier'

/** `min` requests no optional feature and the default limits, to exercise every fallback. */
export type CapsMode = 'full' | 'min'

const OPTIONAL_FEATURES: GPUFeatureName[] = [
  'timestamp-query',
  'indirect-first-instance',
  'shader-f16',
  'float32-filterable',
  'subgroups',
  'rg11b10ufloat-renderable',
]

const LIMITS = [
  'maxTextureDimension2D',
  'maxTextureDimension3D',
  'maxTextureArrayLayers',
  'maxBindGroups',
  'maxDynamicUniformBuffersPerPipelineLayout',
  'maxSampledTexturesPerShaderStage',
  'maxStorageBuffersPerShaderStage',
  'maxStorageTexturesPerShaderStage',
  'maxUniformBufferBindingSize',
  'maxStorageBufferBindingSize',
  'maxBufferSize',
  'minUniformBufferOffsetAlignment',
  'minStorageBufferOffsetAlignment',
  'maxColorAttachments',
  'maxColorAttachmentBytesPerSample',
  'maxComputeWorkgroupStorageSize',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupSizeX',
  'maxComputeWorkgroupsPerDimension',
] as const satisfies (keyof GPUSupportedLimits)[]

/** Frozen at startup. The single source of device capabilities: modules never query the adapter. */
export interface Caps {
  readonly mode: CapsMode
  readonly features: ReadonlySet<string>
  readonly limits: Readonly<Record<typeof LIMITS[number], number>>
  readonly wgsl: ReadonlySet<string>
  readonly adapter: Readonly<{ vendor: string, architecture: string, description: string, fallback: boolean, features: readonly string[] }>
}

export interface Gpu {
  readonly device: GPUDevice
  readonly context: GPUCanvasContext
  readonly format: GPUTextureFormat
  readonly caps: Caps
  tier: Tier
}

export interface GpuOptions {
  caps?: CapsMode
  powerPreference?: GPUPowerPreference
  /** Skips the startup benchmark (URL override, or the tier kept across a device loss). */
  tier?: Tier
  /** 'premultiplied' composites the canvas over the page: passes write premultiplied color. */
  alphaMode?: GPUCanvasAlphaMode
}

/** Undefined when the browser has no WebGPU adapter or canvas context. */
export async function createGpu(canvas: HTMLCanvasElement, { caps: mode = 'full', powerPreference, tier, alphaMode = 'opaque' }: GpuOptions = {}): Promise<Gpu | undefined> {
  const adapter = 'gpu' in navigator
    ? await navigator.gpu.requestAdapter(powerPreference
        ? { powerPreference }
        : {})
    : null
  const context = canvas.getContext('webgpu')
  if (!adapter || !context)
    return undefined
  const full = mode === 'full'
  const device = await adapter.requestDevice({
    label: label('engine', 'device'),
    requiredFeatures: full
      ? OPTIONAL_FEATURES.filter(f => adapter.features.has(f))
      : [],
    requiredLimits: full
      ? Object.fromEntries(LIMITS.map(k => [k, adapter.limits[k]]))
      : {},
  })
  device.onuncapturederror = e => log(`gpu error: ${e.error.message}`)
  const format = navigator.gpu.getPreferredCanvasFormat()
  context.configure({ device, format, alphaMode })
  const { info } = adapter
  const caps: Caps = Object.freeze({
    mode,
    features: new Set(device.features),
    limits: Object.freeze(Object.fromEntries(LIMITS.map(k => [k, device.limits[k]])) as Caps['limits']),
    wgsl: new Set(navigator.gpu.wgslLanguageFeatures),
    adapter: Object.freeze({
      vendor: info.vendor,
      architecture: info.architecture,
      description: info.description,
      fallback: info.isFallbackAdapter ?? false,
      features: [...adapter.features],
    }),
  })
  const gpu: Gpu = {
    device,
    context,
    format,
    caps,
    tier: tier ?? 'low',
  }
  gpu.tier = tier ?? await resolveTier(gpu)
  return gpu
}
