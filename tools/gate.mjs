// Pure percentile and gate logic for `pnpm bench --gate` (M14 R3). Gates read raw samples only, never stored summaries.

/** Nearest rank: the smallest sample with at least p% of samples at or below it. */
export function percentile(samples, p) {
  if (!samples.length)
    return null
  const v = [...samples].sort((a, b) => a - b)
  return v[Math.max(0, Math.ceil(p / 100 * v.length) - 1)]
}

export function summary(v) {
  return {
    n: v.length,
    median: percentile(v, 50),
    p95: percentile(v, 95),
  }
}

/** Per-frame sum of the passes under a prefix (`geometry.`), so a group's p95 is never a sum of pass p95s. */
export function group(run, passes, prefix) {
  const names = passes.filter(n => n.startsWith(prefix))
  if (!names.length || names.some(n => !run.gpuMs[n]))
    return null
  return run.gpuMs[names[0]].map((_, i) => names.reduce((s, n) => s + run.gpuMs[n][i], 0))
}

/** status: 'pass' only when every check passes; any 'fail' wins over 'ungated'. */
export function gate(report, profiles) {
  const checks = []
  const add = (status, check, detail) => checks.push({ status, check, detail })
  const p = profiles[report.profile]
  if (!p) {
    add('fail', 'profile', `unknown profile ${report.profile}`)
    return { status: 'fail', checks }
  }
  if ('factor' in p) {
    if (p.factor == null)
      add('ungated', 'factor', `${report.profile} has a null factor: not a reference profile`)
    else
      add('fail', 'factor', 'a scalar factor never certifies another adapter')
  }
  if (p.status !== 'confirmed')
    add('ungated', 'profile', `${report.profile} is ${p.status ?? 'unconfirmed'} by the owner`)
  const { vendor, architecture } = report.device
  if (!p.adapters?.some(a => a.vendor === vendor && a.architecture === architecture))
    add('fail', 'device', `${vendor}/${architecture} is not a ${report.profile} adapter`)
  if (p.output && p.output.join('x') !== report.output.join('x'))
    add('fail', 'output', `output ${report.output.join('x')}, profile needs ${p.output.join('x')}`)

  if (!report.runs?.length)
    add('fail', 'evidence', 'no runs')
  if (report.timing?.source !== 'timestamp')
    add('fail', 'metric', `GPU timing source ${report.timing?.source}: GPU gates need timestamp queries`)
  report.runs?.forEach((run, r) => {
    if (run.cpuMs.length < report.frames)
      add('fail', 'evidence', `run ${r}: ${run.cpuMs.length}/${report.frames} CPU samples`)
    for (const n of ['frame', ...report.passes]) {
      if ((run.gpuMs[n]?.length ?? 0) < report.frames)
        add('fail', 'evidence', `run ${r}: missing GPU query samples for ${n} (${run.gpuMs[n]?.length ?? 0}/${report.frames})`)
    }
  })

  const worst = samples => Math.max(...report.runs.map(r => percentile(samples(r) ?? [], 95) ?? Infinity))
  const budget = (check, ms, samples) => {
    const got = worst(samples)
    if (got > ms) {
      add('fail', check, `p95 ${Number.isFinite(got)
        ? got.toFixed(3)
        : 'missing'} ms > ${ms} ms`)
    }
  }
  if (report.runs?.length && !checks.some(c => c.check === 'evidence' || c.check === 'metric')) {
    if (p.cpuMs != null)
      budget('cpu', p.cpuMs, r => r.cpuMs)
    if (p.gpuMs != null)
      budget('gpu', p.gpuMs, r => r.gpuMs.frame)
    for (const [prefix, ms] of Object.entries(p.passes ?? {})) {
      if (report.passes.some(n => n.startsWith(prefix)))
        budget(`pass ${prefix}`, ms, r => group(r, report.passes, prefix))
    }
  }
  if (!p.passes)
    add('ungated', 'passes', `${report.profile} has no pass allocations`)

  if (report.renderScale !== 1)
    add('fail', 'quality', `render scale ${report.renderScale}: isolation runs need scale 1`)
  if (!p.tiers)
    add('ungated', 'quality', `${report.profile} has no agreed quality floor`)
  else if (!p.tiers.includes(report.tier))
    add('fail', 'quality', `tier ${report.tier} below the floor (${p.tiers.join(', ')})`)

  const status = checks.some(c => c.status === 'fail')
    ? 'fail'
    : checks.some(c => c.status === 'ungated')
      ? 'ungated'
      : 'pass'
  return { status, checks }
}
