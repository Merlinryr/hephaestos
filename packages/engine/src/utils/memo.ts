/** Per-owner cache: entries die with their owner (e.g. a lost GPUDevice). */
export function memo<K extends object, T>(cache: WeakMap<K, Map<string, T>>, owner: K, key: string, make: () => T): T {
  let map = cache.get(owner)
  if (!map)
    cache.set(owner, map = new Map())
  let value = map.get(key)
  if (value === undefined)
    map.set(key, value = make())
  return value
}
