/** Latest canvas size in device pixels; `onChange` after each resize. Safari has no device-pixel-content-box: CSS size × the current DPR. */
export function watchCanvas(canvas: HTMLCanvasElement, onChange: () => void = () => {}) {
  let css = [canvas.clientWidth, canvas.clientHeight]
  let box: ResizeObserverSize | undefined
  const observer = new ResizeObserver(([entry]) => {
    if (entry) {
      box = entry.devicePixelContentBoxSize?.[0]
      css = [entry.contentRect.width, entry.contentRect.height]
    }
    onChange()
  })
  try {
    observer.observe(canvas, { box: 'device-pixel-content-box' })
  }
  catch {
    observer.observe(canvas)
  }
  // shortcut: Safari reports no resize on a DPR-only change, so an on-demand canvas picks up the new DPR at its next invalidation; add a resolution media query if that shows.
  return {
    size: (): [number, number] => box
      ? [box.inlineSize, box.blockSize]
      : css.map(v => Math.round(v * devicePixelRatio)) as [number, number],
    dispose: () => observer.disconnect(),
  }
}

/** Scales [w, h] down to at most `max` pixels, keeping the aspect ratio; never below 1×1. */
export function fitPixels([w, h]: readonly [number, number], max: number): [number, number] {
  const s = Math.min(1, Math.sqrt(max / (w * h || 1)))
  return [
    Math.max(1, Math.floor(w * s)),
    Math.max(1, Math.floor(h * s)),
  ]
}
