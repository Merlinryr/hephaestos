// Dev-only (agent API, `pnpm caps`): kept out of gpu/index.ts so it stays out of the core bundle.
import type { Gpu } from './device'
import { label } from './conventions'
import { buffer } from './resources'

/** Timestamp quantization in ns: GCD of the gaps between passes submitted ~1 ms apart. Null without `timestamp-query`. */
export async function timestampResolution(gpu: Gpu): Promise<number | null> {
  if (!gpu.caps.features.has('timestamp-query'))
    return null
  const { device } = gpu
  const n = 32
  const querySet = device.createQuerySet({
    label: label('probe', 'timestamps'),
    type: 'timestamp',
    count: n,
  })
  const resolved = buffer(gpu, label('probe', 'resolved'), n * 8, GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC)
  const read = buffer(gpu, label('probe', 'read'), n * 8, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST)
  const submit = (record: (encoder: GPUCommandEncoder) => void): Promise<undefined> => {
    const encoder = device.createCommandEncoder({
      label: label('probe', 'encoder'),
    })
    record(encoder)
    device.queue.submit([
      encoder.finish(),
    ])
    return device.queue.onSubmittedWorkDone()
  }
  for (let i = 0; i < n; i += 2) {
    await submit(e => e.beginComputePass({
      label: label('probe', 'pass'),
      timestampWrites: { querySet, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 },
    }).end())
    await new Promise(r => setTimeout(r, 1))
  }
  await submit((e) => {
    e.resolveQuerySet(querySet, 0, n, resolved, 0)
    e.copyBufferToBuffer(resolved, 0, read, 0, n * 8)
  })
  await read.mapAsync(GPUMapMode.READ)
  const stamps = new BigUint64Array(read.getMappedRange()).slice().sort()
  read.unmap()
  for (const o of [querySet, resolved, read])
    o.destroy()
  const gcd = (a: bigint, b: bigint): bigint => b
    ? gcd(b, a % b)
    : a
  const step = stamps.reduce((g, t, i) => i
    ? gcd(g, t - stamps[i - 1]!)
    : g, 0n)
  return step
    ? Number(step)
    : null
}
