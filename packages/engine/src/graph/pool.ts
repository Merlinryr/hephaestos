import type { Plan } from './compile'
import type { BufferDecl, Size, TextureDecl } from './pass'
import { TEXEL_BYTES } from '../gpu/conventions'
import { isTexture, lifetime } from './compile'

export interface Factory<T, B> {
  texture: (label: string, decl: TextureDecl, size: Size) => T
  buffer: (label: string, decl: BufferDecl) => B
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
    bytes.push(size[0] * size[1] * (TEXEL_BYTES[decl.format] ?? 0) * count)
    return Array.from({ length: count }, (_, k) => make.texture(`graph/${names[i]}${count > 1
      ? `#${k}`
      : ''}`, decl, size))
  })
  const at = (key: string, k: number): T | B => {
    const r = plan.resources[key]
    if (!r)
      throw new Error(`resource ${key} is not in the compiled graph`)
    const pair = slots[r.slot]!
    return pair[k % pair.length]!
  }
  return {
    slots,
    bytes,
    /** History: last frame's. */
    read: (key: string, frame: number) => at(key, frame + 1) as T,
    /** History: this frame's. */
    write: (key: string, frame: number) => at(key, frame) as T,
    buffer: (key: string) => at(key, 0) as B,
  }
}
