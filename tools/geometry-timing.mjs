// Optional second run in the benchmark page. The graph groups compaction and drawing in each pass.
// Measure both render passes directly, leaving compaction, HZB and transitions in the remaining interval.
export async function geometryTiming() {
  const frames = 64
  const count = frames * 5
  const size = count * 8
  const create = GPUDevice.prototype.createCommandEncoder
  let device
  let querySet
  let cursor = 0
  GPUDevice.prototype.createCommandEncoder = function (desc) {
    const encoder = create.call(this, desc)
    if (desc?.label !== 'frame/encoder' || !this.features.has('timestamp-query'))
      return encoder
    device = this
    querySet ??= this.createQuerySet({ type: 'timestamp', count, label: 'bench/geometry' })
    const compute = encoder.beginComputePass.bind(encoder)
    const render = encoder.beginRenderPass.bind(encoder)
    encoder.beginComputePass = d => d?.label === 'geometry/compact' && cursor % 5 === 0
      ? compute({
          ...d,
          timestampWrites: { querySet, beginningOfPassWriteIndex: cursor++ },
        })
      : compute(d)
    encoder.beginRenderPass = d => d.label === 'geometry/prepass' || d.label === 'geometry/late'
      ? render({
          ...d,
          timestampWrites: { querySet, beginningOfPassWriteIndex: cursor++, endOfPassWriteIndex: cursor++ },
        })
      : render(d)
    return encoder
  }
  try {
    await __heph.frames(frames)
  }
  finally {
    GPUDevice.prototype.createCommandEncoder = create
  }
  if (!device || cursor !== count)
    throw new Error('Geometry timings need timestamp-query and both geometry passes')
  const dst = device.createBuffer({ size, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC, label: 'bench/resolve' })
  const read = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST, label: 'bench/read' })
  const encoder = device.createCommandEncoder({ label: 'bench/resolve' })
  encoder.resolveQuerySet(querySet, 0, count, dst, 0)
  encoder.copyBufferToBuffer(dst, 0, read, 0, size)
  device.queue.submit([
    encoder.finish(),
  ])
  await read.mapAsync(GPUMapMode.READ)
  const times = new BigInt64Array(read.getMappedRange())
  const compute = []
  const render = []
  for (let i = 0; i < count; i += 5) {
    const [start, a, b, c, d] = times.subarray(i, i + 5)
    if (!(start <= a && a <= b && b <= c && c <= d && d > start))
      throw new Error('Invalid geometry timestamps')
    compute.push(Number(a - start + c - b))
    render.push(Number(b - a + d - c))
  }
  read.unmap()
  read.destroy()
  dst.destroy()
  querySet.destroy()
  const ms = samples => samples.sort((a, b) => a - b)[frames / 2] / 1e6
  return {
    frames,
    cullHzbMs: ms(compute),
    gbufferMs: ms(render),
  }
}
