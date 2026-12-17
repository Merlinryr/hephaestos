export function bytes(b: number): string {
  return b >= 2 ** 20
    ? `${(b / 2 ** 20).toFixed(1)} MiB`
    : b >= 1024
      ? `${(b / 1024).toFixed(1)} KiB`
      : `${b} B`
}
