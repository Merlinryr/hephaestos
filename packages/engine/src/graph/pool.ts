import type { Plan } from './compile'
import type { BufferDecl, Size, TextureDecl } from './pass'
import { isTexture, lifetime } from './compile'

export interface Factory<T, B> {
  texture: (label: string, decl: TextureDecl, size: Size) => T
  buffer: (label: string, decl: BufferDecl) => B
}

// shortcut: formats the engine uses so far; extend when a pass declares another (unknown formats count 0 bytes).
const BYTES: Partial<Record<GPUTextureFormat, number>> = {
  'r8unorm': 1,
  'rg8unorm': 2,
  'rgba8unorm': 4,
  'rgba8unorm-srgb': 4,
  'bgra8unorm': 4,
  'r16float': 2,
  'rg16float': 4,
  'rgba16float': 8,
  'r32float': 4,
  'r32uint': 4,
  'rg32float': 8,
  'rgba32float': 16,
  'rg11b10ufloat': 4,
  'rgb10a2unorm': 4,
  'depth32float': 4,
}

export function textureSize(decl: TextureDecl, render: Size, output: Size): Size {
  const [w, h] = decl.relative === 'output'
    ? output
    : render
  const s = decl.scale ?? 1
  return [
    Math.max(1, Math.round(w * s)),
    Math.max(1, Math.round(h * s)),
  ]
}

/** GPU memory per plan slot. History slots hold two textures, swapped by frame parity. */
export function allocate<T, B>(plan: Plan, render: Size, output: Size, make: Factory<T, B>) {
  const names = plan.slots.map((_, i) => Object.keys(plan.resources).filter(n => plan.resources[n]!.slot === i).join('+'))
  const bytes: number[] = []
  const slots = plan.slots.map((decl, i) => {
    if (!isTexture(decl)) {
      bytes.push(decl.size)
      return [
        make.buffer(`graph/${names[i]}`, decl),
      ]
    }
    const size = textureSize(decl, render, output)
    const count = lifetime(decl) === 'history'
      ? 2
      : 1
    bytes.push(size[0] * size[1] * (BYTES[decl.format] ?? 0) * count)
    return Array.from({ length: count }, (_, k) => make.texture(`graph/${names[i]}${count > 1
      ? `#${k}`
      : ''}`, decl, size))
  })
  const at = (name: string, k: number): T | B => {
    const r = plan.resources[name]
    if (!r)
      throw new Error(`resource ${name} is not in the compiled graph`)
    const pair = slots[r.slot]!
    return pair[k % pair.length]!
  }
  return {
    slots,
    bytes,
    /** History: last frame's. */
    read: (name: string, frame: number) => at(name, frame + 1) as T,
    /** History: this frame's. */
    write: (name: string, frame: number) => at(name, frame) as T,
    buffer: (name: string) => at(name, 0) as B,
  }
}
