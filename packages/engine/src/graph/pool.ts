import type { Plan } from './compile'
import type { BufferDecl, ResourceDecl, Size, TextureDecl } from './pass'
import { TEXEL_BYTES } from '../gpu/conventions'
import { isTexture, lifetime } from './compile'

export interface Factory<T, B> {
  texture: (label: string, decl: TextureDecl, size: Size) => T
  buffer: (label: string, decl: BufferDecl) => B
}

export function textureSize(decl: TextureDecl, render: Size, output: Size): Size {
  if (decl.size)
    return decl.size
  const [w, h] = decl.relative === 'output'
    ? output
    : render
  const s = decl.scale ?? 1
  const side = (n: number): number => decl.pow2
    ? 2 ** Math.ceil(Math.log2(n))
    : n
  return [
    Math.max(1, Math.ceil(side(w) * s)),
    Math.max(1, Math.ceil(side(h) * s)),
  ]
}

export function mipCount(decl: TextureDecl, [w, h]: Size): number {
  return decl.mips
    ? Math.floor(Math.log2(Math.max(w, h))) + 1
    : 1
}

/** Texels of the whole chain: each level halves, rounding down, to at least 1. */
function texels(decl: TextureDecl, [w, h]: Size): number {
  let n = 0
  for (let k = 0; k < mipCount(decl, [w, h]); k++)
    n += Math.max(1, w >> k) * Math.max(1, h >> k)
  return n * (decl.layers ?? 1)
}

export function retainOnResize(decl: ResourceDecl): boolean {
  return !!decl.retainOnResize && (!isTexture(decl) || (!!decl.size && lifetime(decl) === 'persistent'))
}

/** GPU memory per plan slot. History slots hold two textures, swapped by frame parity. */
export function allocate<T, B>(plan: Plan, render: Size, output: Size, make: Factory<T, B>, previous?: (T | B)[][]) {
  const names = plan.slots.map((_, i) => Object.keys(plan.resources).filter(n => plan.resources[n]!.slot === i).join('+'))
  const bytes: number[] = []
  const slots = plan.slots.map((decl, i) => {
    if (!isTexture(decl)) {
      bytes.push(decl.size)
      if (retainOnResize(decl) && previous?.[i])
        return previous[i]
      return [
        make.buffer(`graph/${names[i]}`, decl),
      ]
    }
    const size = textureSize(decl, render, output)
    const count = lifetime(decl) === 'history'
      ? 2
      : 1
    bytes.push(texels(decl, size) * (TEXEL_BYTES[decl.format] ?? 0) * count)
    if (retainOnResize(decl) && previous?.[i])
      return previous[i]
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
