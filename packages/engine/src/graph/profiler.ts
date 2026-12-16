import type { Gpu } from '../gpu/device'
import { label } from '../gpu/conventions'
import { buffer } from '../gpu/resources'

const WINDOW = 64
const RING = 4
export const FRAME = 'frame'

export interface Timing { gpuMs: number, cpuMs: number }

function median(v: number[]): number {
  return v.length
    ? +[...v].sort((a, b) => a - b)[v.length >> 1]!.toFixed(3)
    : 0
}

/**
 * With `timestamp-query`: an empty compute pass writes one timestamp before each graph pass and after the last, so passes need no
 * cooperation. Resolved into a ring of readback buffers; a frame with no free buffer goes untimed, never stalls.
 * Without it: whole-frame GPU time from submit to `onSubmittedWorkDone`.
 */
export function createProfiler(gpu: Gpu, onFrame: (t: Timing) => void) {
  const { device } = gpu
  const stamps = gpu.caps.features.has('timestamp-query')
  const samples = new Map<string, { gpu: number[], cpu: number[] }>()
  const pending = new Set<Promise<void>>()
  let names: string[] = []
  let querySet: GPUQuerySet | undefined
  let resolve: GPUBuffer | undefined
  let free: GPUBuffer[] = []
  let current: GPUBuffer | undefined
  const push = (name: string, key: 'gpu' | 'cpu', ms: number): void => {
    let s = samples.get(name)
    if (!s)
      samples.set(name, s = { gpu: [], cpu: [] })
    s[key].push(ms)
    if (s[key].length > WINDOW)
      s[key].shift()
  }
  const track = (p: Promise<void>): void => {
    pending.add(p)
    void p.finally(() => pending.delete(p))
  }
  return {
    /** On compile: one query per pass boundary. */
    reset(passes: string[]): void {
      names = passes
      samples.clear()
      if (!stamps)
        return
      for (const o of [querySet, resolve, ...free])
        o?.destroy()
      const n = passes.length + 1
      querySet = device.createQuerySet({
        label: label('profiler', 'timestamps'),
        type: 'timestamp',
        count: n,
      })
      resolve = buffer(gpu, label('profiler', 'resolve'), n * 8, GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC)
      free = Array.from({ length: RING }, (_, i) => buffer(gpu, label('profiler', `read${i}`), n * 8, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST))
    },
    begin(): void {
      current = free.pop()
    },
    mark(encoder: GPUCommandEncoder, i: number): void {
      if (current) {
        encoder.beginComputePass({
          label: label('profiler', 'mark'),
          timestampWrites: { querySet: querySet!, beginningOfPassWriteIndex: i },
        }).end()
      }
    },
    cpu(pass: string, ms: number): void {
      push(pass, 'cpu', ms)
    },
    end(encoder: GPUCommandEncoder): void {
      if (!current)
        return
      encoder.resolveQuerySet(querySet!, 0, names.length + 1, resolve!, 0)
      encoder.copyBufferToBuffer(resolve!, 0, current, 0, current.size)
    },
    /** After submit, with the frame's main-thread ms. */
    submitted(cpuMs: number): void {
      push(FRAME, 'cpu', cpuMs)
      const frame = (gpuMs: number): void => {
        push(FRAME, 'gpu', gpuMs)
        onFrame({ cpuMs, gpuMs })
      }
      // shortcut: includes queue latency (~4 ms on nvidia/lovelace), so DRS drops early on this path; replace if a better no-timestamp signal appears (M14).
      if (!stamps) {
        const t0 = performance.now()
        return track(device.queue.onSubmittedWorkDone().then(() => frame(performance.now() - t0), () => {}))
      }
      const read = current
      if (!read)
        return
      const order = names
      current = undefined
      track(read.mapAsync(GPUMapMode.READ).then(() => {
        const t = new BigInt64Array(read.getMappedRange().slice(0))
        read.unmap()
        if (order === names)
          free.push(read)
        else
          read.destroy()
        const ms = (a: number, b: number): number => Number(t[b]! - t[a]!) / 1e6
        if (ms(0, order.length) <= 0)
          return
        order.forEach((name, i) => push(name, 'gpu', Math.max(0, ms(i, i + 1))))
        frame(ms(0, order.length))
      }, () => {}))
    },
    /** Resolves once every submitted frame's timing is in. */
    flush: (): Promise<unknown> => Promise.all(pending),
    /** Rolling medians over the last 64 frames, `frame` included. */
    profile(): Record<string, Timing> {
      return Object.fromEntries([...names, FRAME].map(n => [
        n,
        {
          gpuMs: median(samples.get(n)?.gpu ?? []),
          cpuMs: median(samples.get(n)?.cpu ?? []),
        },
      ]))
    },
  }
}

export type Profiler = ReturnType<typeof createProfiler>
