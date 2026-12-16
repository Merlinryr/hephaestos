/** Latest canvas size in device pixels. Safari has no device-pixel-content-box: falls back to CSS size × DPR. */
export function watchCanvas(canvas: HTMLCanvasElement): () => [number, number] {
  const css = (w: number, h: number): [number, number] => [
    Math.round(w * devicePixelRatio),
    Math.round(h * devicePixelRatio),
  ]
  // Set now: the observer fires after layout, a frame may render first.
  let size = css(canvas.clientWidth, canvas.clientHeight)
  const observer = new ResizeObserver(([entry]) => {
    const box = entry?.devicePixelContentBoxSize?.[0]
    if (entry) {
      size = box
        ? [box.inlineSize, box.blockSize]
        : css(entry.contentRect.width, entry.contentRect.height)
    }
  })
  try {
    observer.observe(canvas, { box: 'device-pixel-content-box' })
  }
  catch {
    observer.observe(canvas)
  }
  return () => size
}

/** Scales [w, h] down to at most `max` pixels, keeping the aspect ratio; never below 1×1. */
export function fitPixels([w, h]: readonly [number, number], max: number): [number, number] {
  const s = Math.min(1, Math.sqrt(max / (w * h || 1)))
  return [
    Math.max(1, Math.floor(w * s)),
    Math.max(1, Math.floor(h * s)),
  ]
}
