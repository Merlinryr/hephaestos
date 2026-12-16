import type { Gpu } from './device'
import { memo } from '../utils/memo'
import { label as labelOf } from './conventions'

export function buffer({ device }: Gpu, label: string, size: number, usage: GPUBufferUsageFlags): GPUBuffer {
  return device.createBuffer({ label, size, usage })
}

export function texture({ device }: Gpu, label: string, desc: Omit<GPUTextureDescriptor, 'label'>): GPUTexture {
  return device.createTexture({ ...desc, label })
}

export function upload({ device }: Gpu, target: GPUBuffer, src: GPUAllowSharedBufferSource, offset = 0): void {
  return device.queue.writeBuffer(target, offset, src)
}

/** Order-independent key of a sampler descriptor, label excluded. */
export function samplerKey(desc: GPUSamplerDescriptor): string {
  return JSON.stringify(Object.entries(desc).filter(([k]) => k !== 'label').sort(([a], [b]) => a < b
    ? -1
    : 1))
}

const samplers = new WeakMap<GPUDevice, Map<string, GPUSampler>>()

export function sampler({ device }: Gpu, desc: Omit<GPUSamplerDescriptor, 'label'> = {}): GPUSampler {
  const key = samplerKey(desc)
  return memo(samplers, device, key, () => device.createSampler({
    ...desc,
    label: labelOf('shared', `sampler${key}`),
  }))
}

/** Doubles on demand and copies old content GPU-side. Rebuild bind groups when `version` changes. */
export class GrowBuffer {
  buffer: GPUBuffer
  version = 0

  constructor(private readonly gpu: Gpu, readonly label: string, size: number, usage: GPUBufferUsageFlags) {
    this.buffer = buffer(gpu, label, Math.max(4, Math.ceil(size / 4) * 4), usage | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST)
  }

  /** Grows to hold at least `bytes`. True when the GPUBuffer was replaced. */
  reserve(bytes: number): boolean {
    const old = this.buffer
    let size = old.size
    while (size < bytes)
      size *= 2
    if (size === old.size)
      return false
    const { device } = this.gpu
    this.buffer = buffer(this.gpu, this.label, size, old.usage)
    const encoder = device.createCommandEncoder({
      label: labelOf(this.label, 'grow'),
    })
    encoder.copyBufferToBuffer(old, 0, this.buffer, 0, old.size)
    device.queue.submit([
      encoder.finish(),
    ])
    old.destroy()
    this.version++
    return true
  }
}
