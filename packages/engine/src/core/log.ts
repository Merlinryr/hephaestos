const entries: string[] = []

export function log(message: string): void {
  entries.push(`${performance.now().toFixed(1)} ${message}`)
  if (entries.length > 200)
    entries.shift()
}

export const logs = (): readonly string[] => entries
