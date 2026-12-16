import type { Pass, ResourceDecl, TextureDecl } from './pass'
import { CANVAS } from './pass'

export interface Plan {
  order: Pass[]
  culled: string[]
  /** Per used resource: its declaration and the memory slot it lives in. Transients may share a slot. */
  resources: Record<string, { decl: ResourceDecl, slot: number }>
  slots: ResourceDecl[]
}

export const isTexture = (d: ResourceDecl): d is TextureDecl => 'format' in d
export function lifetime(d: ResourceDecl): string {
  return isTexture(d)
    ? d.lifetime ?? 'transient'
    : 'persistent'
}

function declarations(passes: readonly Pass[]): Map<string, ResourceDecl> {
  const decls = new Map<string, ResourceDecl>()
  for (const p of passes) {
    for (const [name, d] of Object.entries(p.resources ?? {})) {
      const prev = decls.get(name)
      if (prev && JSON.stringify(prev) !== JSON.stringify(d))
        throw new Error(`resource ${name} is declared twice with different descriptors (${p.name})`)
      decls.set(name, d)
    }
  }
  return decls
}

/** Passes reachable backwards from the canvas writers. */
function live(passes: readonly Pass[]): Set<Pass> {
  const alive = new Set(passes.filter(p => p.writes.includes(CANVAS)))
  const needed = new Set<string>()
  for (let grew = true; grew;) {
    grew = false
    for (const p of alive)
      p.reads.forEach(r => needed.add(r))
    for (const p of passes) {
      if (!alive.has(p) && p.writes.some(w => needed.has(w)))
        grew = !!alive.add(p)
    }
  }
  return alive
}

/** Dependency edges (from → to, as list indices). A read binds to the nearest preceding writer, else (pure readers only) to the last writer, so passes touching one resource keep list order. History resources add no edges. */
function edges(passes: readonly Pass[], history: (name: string) => boolean): Set<number>[] {
  const out = passes.map(() => new Set<number>())
  const lastWriter = new Map<string, number>()
  const readers = new Map<string, number[]>()
  const deferred: [string, number][] = []
  const edge = (from: number | undefined, to: number): void => {
    if (from !== undefined && from !== to)
      out[from]!.add(to)
  }
  passes.forEach((p, i) => {
    for (const r of p.reads.filter(r => !history(r))) {
      if (lastWriter.has(r))
        edge(lastWriter.get(r), i)
      else if (!p.writes.includes(r))
        deferred.push([r, i])
      readers.set(r, [
        ...readers.get(r) ?? [],
        i,
      ])
    }
    for (const w of p.writes.filter(w => !history(w))) {
      edge(lastWriter.get(w), i)
      readers.get(w)?.forEach(k => lastWriter.has(w) && edge(k, i))
      lastWriter.set(w, i)
      readers.set(w, [])
    }
  })
  for (const [r, i] of deferred)
    edge(lastWriter.get(r), i)
  return out
}

function cyclePath(out: Set<number>[], left: Set<number>, passes: readonly Pass[]): string {
  const stack: number[] = []
  const seen = new Set<number>()
  const visit = (n: number): number[] | undefined => {
    if (stack.includes(n)) {
      return [
        ...stack.slice(stack.indexOf(n)),
        n,
      ]
    }
    if (seen.has(n))
      return undefined
    seen.add(n)
    stack.push(n)
    for (const m of out[n]!) {
      const found = left.has(m) && visit(m)
      if (found)
        return found
    }
    stack.pop()
    return undefined
  }
  for (const n of left) {
    const path = visit(n)
    if (path)
      return path.map(i => passes[i]!.name).join(' → ')
  }
  return ''
}

/** Stable topological order: among ready passes, the earliest in the app's list runs first. */
function sort(passes: readonly Pass[], out: Set<number>[]): Pass[] {
  const indegree = passes.map(() => 0)
  out.forEach(s => s.forEach(m => indegree[m]!++))
  const left = new Set(passes.keys())
  const order: Pass[] = []
  while (left.size) {
    const next = [...left].find(i => indegree[i] === 0)
    if (next === undefined)
      throw new Error(`graph cycle: ${cyclePath(out, left, passes)}`)
    left.delete(next)
    order.push(passes[next]!)
    out[next]!.forEach(m => indegree[m]!--)
  }
  return order
}

/** Run on config change only (pass list, toggle). Sizes do not enter: resize reallocates without recompiling. */
export function compile(list: readonly Pass[], disabled: ReadonlySet<string> = new Set()): Plan {
  const names = new Set<string>()
  for (const p of list) {
    if (names.has(p.name))
      throw new Error(`pass ${p.name} is used twice`)
    names.add(p.name)
  }
  const decls = declarations(list)
  const history = (n: string): boolean => decls.get(n) !== undefined && lifetime(decls.get(n)!) === 'history'
  const enabled = list.filter(p => !disabled.has(p.name))
  for (const p of enabled) {
    for (const r of [
      ...p.reads,
      ...p.writes,
    ]) {
      if (r !== CANVAS && !decls.has(r))
        throw new Error(`pass ${p.name} uses undeclared resource ${r}`)
    }
  }
  const alive = live(enabled)
  const kept = enabled.filter(p => alive.has(p))
  const order = sort(kept, edges(kept, history))

  const span = new Map<string, [number, number]>()
  order.forEach((p, i) => [
    ...p.reads,
    ...p.writes,
  ].forEach((r) => {
    if (r !== CANVAS)
      span.set(r, [span.get(r)?.[0] ?? i, i])
  }))
  const resources: Plan['resources'] = {}
  const slots: ResourceDecl[] = []
  const free: { key: string, last: number, slot: number }[] = []
  for (const [name, [first, last]] of [...span].sort((a, b) => a[1][0] - b[1][0])) {
    const decl = decls.get(name)!
    const key = JSON.stringify(decl)
    const reuse = lifetime(decl) === 'transient'
      ? free.find(f => f.key === key && f.last < first)
      : undefined
    const slot = reuse?.slot ?? slots.push(decl) - 1
    if (reuse)
      reuse.last = last
    else if (lifetime(decl) === 'transient')
      free.push({ key, last, slot })
    resources[name] = { decl, slot }
  }
  return {
    order,
    culled: enabled.filter(p => !alive.has(p)).map(p => p.name),
    resources,
    slots,
  }
}
