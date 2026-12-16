import type { Gpu } from './device'
import type { Defines } from './preprocess'
import { log } from '../core/log'
import { memo } from '../utils/memo'
import { gpuDefines, shaderModule } from './shader'

/** Explicit layout only (no 'auto'); label required; module comes from `shader` + caps defines + `defines`. */
interface PipelineSource {
  label: string
  shader: string
  defines?: Defines
  layout: GPUPipelineLayout
}

export type RenderPipelineDesc = Omit<GPURenderPipelineDescriptor, 'label' | 'layout' | 'vertex' | 'fragment'> & PipelineSource & {
  vertex: Omit<GPUVertexState, 'module'>
  fragment?: Omit<GPUFragmentState, 'module'>
}

export type ComputePipelineDesc = Omit<GPUComputePipelineDescriptor, 'label' | 'layout' | 'compute'> & PipelineSource & {
  compute: Omit<GPUProgrammableStage, 'module'>
}

const pipelines = new WeakMap<GPUDevice, Map<string, Promise<unknown>>>()

/** Cached per device by (shader, defines, layout label, targets, state). */
function cached<T>(gpu: Gpu, desc: PipelineSource, create: (module: GPUShaderModule) => Promise<T>): Promise<T> {
  const defines = {
    ...gpuDefines(gpu),
    ...desc.defines,
  }
  const key = JSON.stringify({ ...desc, defines, layout: desc.layout.label })
  return memo(pipelines, gpu.device, key, async () => {
    const t0 = performance.now()
    const module = await shaderModule(gpu, desc.shader, defines)
    if (!import.meta.env.DEV)
      return create(module)
    // Popped before awaiting so concurrent creations and frames keep their own scope.
    gpu.device.pushErrorScope('validation')
    const pending = create(module)
    const [pipeline, error] = await Promise.all([
      pending,
      gpu.device.popErrorScope(),
    ])
    if (error)
      throw new Error(`pipeline ${desc.label}: ${error.message}`)
    log(`pipeline ${desc.label}: ${(performance.now() - t0).toFixed(1)} ms`)
    return pipeline
  }) as Promise<T>
}

export function renderPipeline(gpu: Gpu, desc: RenderPipelineDesc): Promise<GPURenderPipeline> {
  const { vertex, fragment, ...rest } = desc
  return cached(gpu, desc, module => gpu.device.createRenderPipelineAsync({
    ...rest,
    vertex: { ...vertex, module },
    ...(fragment && {
      fragment: { ...fragment, module },
    }),
  }))
}

export function computePipeline(gpu: Gpu, desc: ComputePipelineDesc): Promise<GPUComputePipeline> {
  return cached(gpu, desc, module => gpu.device.createComputePipelineAsync({
    ...desc,
    compute: { ...desc.compute, module },
  }))
}
