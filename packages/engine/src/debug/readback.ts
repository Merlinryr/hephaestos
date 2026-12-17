import type { Gpu } from '../gpu'
import { label, TEXEL_BYTES } from '../gpu'

export interface Pixels { width: number, height: number, format: GPUTextureFormat, data: DataView, bytesPerRow: number }

/** Records a copy of a texture region into a mappable buffer; `read()` after submit maps it. */
export function copyTexture(gpu: Gpu, encoder: GPUCommandEncoder, texture: GPUTexture, mipLevel = 0, origin: [number, number] = [0, 0], size: [number, number] = [
  Math.max(1, texture.width >> mipLevel),
  Math.max(1, texture.height >> mipLevel),
]) {
  const bpp = TEXEL_BYTES[texture.format]
  if (!bpp)
    throw new Error(`readback: unsupported format ${texture.format}`)
  const bytesPerRow = Math.ceil(size[0] * bpp / 256) * 256
  const buffer = gpu.device.createBuffer({
    label: label('debug', 'readback'),
    size: bytesPerRow * size[1],
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })
  encoder.copyTextureToBuffer(
    {
      texture,
      mipLevel,
      origin,
      ...(texture.format === 'depth32float' && { aspect: 'depth-only' as const }),
    },
    { buffer, bytesPerRow },
    size,
  )
  return async (): Promise<Pixels> => {
    await buffer.mapAsync(GPUMapMode.READ)
    const data = new DataView(buffer.getMappedRange().slice(0))
    buffer.destroy()
    return {
      width: size[0],
      height: size[1],
      format: texture.format,
      data,
      bytesPerRow,
    }
  }
}

function half(h: number): number {
  const e = h >> 10 & 0x1F
  const m = h & 0x3FF
  const v = e === 0
    ? m * 2 ** -24
    : e === 31
      ? (m ? Number.NaN : Infinity)
      : (1 + m / 1024) * 2 ** (e - 15)
  return h & 0x8000
    ? -v
    : v
}

function srgb(c: number): number {
  return Math.round(255 * (c <= 0.0031308
    ? c * 12.92
    : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055))
}

/** Single-channel float texels (r32float, depth32float), row-major without padding. */
export function toFloats({ width, height, data, bytesPerRow }: Pixels): number[] {
  return Array.from({ length: width * height }, (_, i) => data.getFloat32(Math.floor(i / width) * bytesPerRow + i % width * 4, true))
}

/**
 * PNG data URL, opaque. Colour formats as displayed (float: clamped, sRGB-encoded); single-channel floats (depth)
 * as grey; r32uint as its low 3 bytes in RGB (a handle's slot index; a canvas would premultiply a 4th byte in alpha).
 */
export async function toPng({ width, height, format, data, bytesPerRow }: Pixels): Promise<string> {
  const out = new ImageData(width, height)
  const px = out.data
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * bytesPerRow + x * (TEXEL_BYTES[format] ?? 4)
      const o = (y * width + x) * 4
      px[o + 3] = 255
      if (format === 'rgba16float') {
        for (let c = 0; c < 3; c++) px[o + c] = srgb(Math.min(half(data.getUint16(i + c * 2, true)), 1))
      }
      else if (format === 'r32float' || format === 'depth32float') {
        px.fill(Math.round(Math.min(Math.max(data.getFloat32(i, true), 0), 1) * 255), o, o + 3)
      }
      else {
        for (let c = 0; c < 3; c++) {
          px[o + c] = data.getUint8(i + (format === 'bgra8unorm'
            ? 2 - c
            : c))
        }
      }
    }
  }
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(out, 0, 0)
  const reader = new FileReader()
  reader.readAsDataURL(await canvas.convertToBlob({ type: 'image/png' }))
  await new Promise(resolve => reader.onload = resolve)
  return reader.result as string
}
