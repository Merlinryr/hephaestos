import type { Caps, Gpu } from '../gpu/device'

/** `transient` lives within a frame and may share memory; `persistent` survives frames; `history` is persistent and double-buffered. */
export type Lifetime = 'transient' | 'persistent' | 'history'

export interface TextureDecl {
  format: GPUTextureFormat
  usage: GPUTextureUsageFlags
  /** Of render size (default) or output size. */
  scale?: 1 | 0.5 | 0.25
  relative?: 'render' | 'output'
  /** Rounds each side up to a power of two before `scale` (HZB). */
  pow2?: boolean
  /** The full mip chain down to 1 × 1. */
  mips?: boolean
  /** A fixed size, instead of one relative to render or output size (shadow maps). */
  size?: Size
  /** Array layers (default 1). */
  layers?: number
  lifetime?: Lifetime
  /** Only fixed-size persistent textures qualify. */
  retainOnResize?: boolean
}

export interface BufferDecl {
  /** Preserve a size-independent cache across resizes within the same plan. */
  retainOnResize?: boolean
  size: number
  usage: GPUBufferUsageFlags
}

export type ResourceDecl = TextureDecl | BufferDecl

export type Size = readonly [number, number]

export interface PassContext {
  readonly gpu: Gpu
  readonly caps: Caps
  /** Group 0: FrameUniforms. */
  readonly frame: GPUBindGroup
  readonly renderSize: Size
  /** Ping-pong index within this resource allocation. */
  readonly historySlot?: number
  readonly previousJitter: readonly [number, number]
  readonly stillFrames: number
  readonly outputSize: Size
  /** History resources: last frame's. `canvas` is the output texture. */
  read: (name: string) => GPUTexture
  /** History resources: this frame's. */
  write: (name: string) => GPUTexture
  buffer: (name: string) => GPUBuffer
}

/**
 * A name in both `reads` and `writes` (transients) means sample, then write a new version in other memory: `read` and `write` give
 * different textures and the pass must cover the target fully. A name only in `writes` means draw on top (loadOp 'load', blending).
 */
export interface Pass {
  name: string
  /** Low-tier implementation, or null to omit this pass and its resources. */
  low?: Pass | null
  kind: 'render' | 'compute'
  reads: string[]
  writes: string[]
  /** Resources this pass introduces, by name. Any pass may read them. */
  resources?: Record<string, ResourceDecl>
  /** Never culled: the pass has effects outside the graph (it writes buffers it owns). */
  keep?: boolean
  /** Device objects (pipelines, layouts): at use(), after device loss and on tier change. */
  restore?: (gpu: Gpu) => Promise<void>
  /** Resource-bound objects (bind groups): after every compile, resize or render-scale change. */
  setup?: (ctx: PassContext) => void
  record: (encoder: GPUCommandEncoder, ctx: PassContext) => void
}

export const CANVAS = 'canvas'
