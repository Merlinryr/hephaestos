import { label } from './conventions'

export type Caps = 'full' | 'min'

/** `min` requests no optional feature and the default limits, to exercise every fallback. */
export async function requestDevice(caps: Caps): Promise<GPUDevice | undefined> {
  const adapter = 'gpu' in navigator
    ? await navigator.gpu.requestAdapter()
    : null
  if (!adapter)
    return undefined
  return adapter.requestDevice({
    label: label('engine', 'device'),
    requiredFeatures: caps === 'min'
      ? []
      : [...adapter.features] as GPUFeatureName[],
  })
}
