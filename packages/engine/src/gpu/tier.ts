import type { Gpu } from './device'
import { log } from '../core/log'
import { HDR_FORMAT, label } from './conventions'
import { computePipeline, renderPipeline } from './pipeline'
import { buffer, texture } from './resources'

export const TIERS = ['low', 'mid', 'high'] as const
export type Tier = typeof TIERS[number]

/** Output pixel cap per tier: 720p, 1440p, 4K. */
export const TIER_MAX_PIXELS: Readonly<Record<Tier, number>> = { low: 1280 * 720, mid: 2560 * 1440, high: 3840 * 2160 }

// shortcut: lower bound of dynamic resolution, picked so higher tiers keep more detail; tune on the M14 device matrix.
export const TIER_MIN_SCALE: Readonly<Record<Tier, number>> = { low: 0.5, mid: 0.6, high: 0.7 }

export const isTier = (v: unknown): v is Tier => TIERS.includes(v as Tier)

// Architecture §5: mobile runs `low`. iPadOS Safari reports a Mac user agent.
function isMobile(): boolean {
  return /Android|iPhone|iPad|Mobi/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
}

export async function resolveTier(gpu: Gpu): Promise<Tier> {
  if (gpu.caps.adapter.fallback || isMobile())
    return 'low'
  const ms = await benchmark(gpu)
  // shortcut: thresholds from one RTX 40-series (1.3 ms) plus estimates for 3060 / Iris Xe; tune on the M14 device matrix.
  const tier = ms < 3
    ? 'high'
    : ms < 10
      ? 'mid'
      : 'low'
  log(`tier benchmark ${ms.toFixed(2)} ms/frame → ${tier}`)
  return tier
}

/** Mean ms per frame of 16× fullscreen HDR overdraw at 1080p plus a 1M-thread ALU dispatch. One timed warm-up frame (slow GPUs stop there), then 30 frames in one submit so queue latency is amortized. */
async function benchmark(gpu: Gpu): Promise<number> {
  const { device } = gpu
  const sinkLayout = device.createBindGroupLayout({
    label: label('tier', 'sink'),
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'storage' },
      },
    ],
  })
  const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one' }
  const [fill, alu] = await Promise.all([
    renderPipeline(gpu, {
      label: label('tier', 'fill'),
      shader: 'gpu/bench.wgsl',
      layout: device.createPipelineLayout({
        label: label('tier', 'fill-layout'),
        bindGroupLayouts: [],
      }),
      vertex: { entryPoint: 'vs' },
      fragment: {
        entryPoint: 'fs',
        targets: [
          {
            format: HDR_FORMAT,
            blend: { color: add, alpha: add },
          },
        ],
      },
    }),
    computePipeline(gpu, {
      label: label('tier', 'alu'),
      shader: 'gpu/bench.wgsl',
      layout: device.createPipelineLayout({
        label: label('tier', 'alu-layout'),
        bindGroupLayouts: [sinkLayout],
      }),
      compute: { entryPoint: 'cs' },
    }),
  ])
  const target = texture(gpu, label('tier', 'target'), {
    size: [1920, 1080],
    format: HDR_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })
  const sink = buffer(gpu, label('tier', 'sink'), 4, GPUBufferUsage.STORAGE)
  const group = device.createBindGroup({
    label: label('tier', 'sink'),
    layout: sinkLayout,
    entries: [
      {
        binding: 0,
        resource: { buffer: sink },
      },
    ],
  })
  const view = target.createView()
  const run = async (frames: number): Promise<number> => {
    const t0 = performance.now()
    const encoder = device.createCommandEncoder({
      label: label('tier', 'encoder'),
    })
    for (let i = 0; i < frames; i++) {
      const pass = encoder.beginRenderPass({
        label: label('tier', 'fill'),
        colorAttachments: [
          { view, loadOp: 'clear', storeOp: 'store' },
        ],
      })
      pass.setPipeline(fill)
      pass.draw(3, 16)
      pass.end()
      const cpass = encoder.beginComputePass({
        label: label('tier', 'alu'),
      })
      cpass.setPipeline(alu)
      cpass.setBindGroup(0, group)
      cpass.dispatchWorkgroups(256, 64)
      cpass.end()
    }
    device.queue.submit([
      encoder.finish(),
    ])
    await device.queue.onSubmittedWorkDone()
    return (performance.now() - t0) / frames
  }
  const warm = await run(1)
  const ms = warm > 50
    ? warm
    : await run(30)
  target.destroy()
  sink.destroy()
  return ms
}
