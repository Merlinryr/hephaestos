import type { Pass, ResourceDecl, TextureDecl } from './pass'
import { describe, expect, it } from 'vitest'
import { compile } from './compile'
import { allocate, mipCount, textureSize } from './pool'

const tex = (lifetime: 'transient' | 'persistent' | 'history' = 'transient', format: GPUTextureFormat = 'rgba16float'): ResourceDecl => ({ format, usage: 0x10, lifetime })
function pass(name: string, reads: string[], writes: string[], resources: Record<string, ResourceDecl> = {}): Pass {
  return {
    name,
    kind: 'render',
    reads,
    writes,
    resources,
    record: () => {},
  }
}

// Architecture §3b, with "prev" reads as history resources.
const FRAME = [
  pass('cull', ['instances', 'hzb'], ['visible', 'hzb'], {
    instances: { size: 64, usage: 0x80 },
    visible: tex(),
    hzb: tex('history', 'r32float'),
  }),
  pass('geometry', ['visible'], ['gbuffer', 'depth'], {
    gbuffer: tex(),
    depth: tex('transient', 'depth32float'),
  }),
  pass('shadows', ['depth', 'gbuffer'], ['sun'], {
    sun: tex(),
  }),
  pass('gi', ['depth', 'gbuffer', 'hdr.prev', 'sun'], ['ao', 'gi.sh'], {
    'ao': tex(),
    'gi.sh': tex(),
    'hdr.prev': tex('history'),
  }),
  pass('clusters', ['depth'], ['clusters'], {
    clusters: tex(),
  }),
  pass('lighting', [
    'gbuffer',
    'sun',
    'ao',
    'gi.sh',
    'clusters',
  ], ['hdr'], {
    hdr: tex(),
  }),
  pass('fog', ['depth', 'hdr'], ['hdr']),
  pass('forward', ['hdr', 'depth'], ['hdr']),
  pass('dof', ['hdr', 'depth'], ['hdr']),
  pass('taa', ['hdr', 'taa.history'], ['hdr.out', 'taa.history', 'hdr.prev'], {
    'hdr.out': tex(),
    'taa.history': tex('history'),
  }),
  pass('debug', ['hdr.out', 'depth'], ['hdr.out']),
  pass('display', ['hdr.out'], ['canvas']),
]
const names = (ps: Pass[]): string[] => ps.map(p => p.name)

describe('graph compile', () => {
  it('keeps the §3b frame order', () => {
    expect(names(compile(FRAME).order)).toEqual(names(FRAME))
  })

  it('orders by reads/writes, ties broken by list position', () => {
    const [cull, geometry, shadows, gi, clusters, lighting, , , , taa, , display] = FRAME
    const reversed = [
      display!,
      taa!,
      lighting!,
      clusters!,
      gi!,
      shadows!,
      geometry!,
      cull!,
    ]
    expect(names(compile(reversed).order)).toEqual([
      'cull',
      'geometry',
      'clusters',
      'shadows',
      'gi',
      'lighting',
      'taa',
      'display',
    ])
  })

  it('runs passes touching the same resource in list order', () => {
    const [, , , , , lighting, fog, forward, dof] = FRAME
    const plan = compile([
      ...FRAME.filter(p => ![lighting, fog, forward, dof].includes(p)),
      dof!,
      fog!,
      lighting!,
      forward!,
    ])
    expect(names(plan.order).filter(n => ['lighting', 'fog', 'forward', 'dof'].includes(n))).toEqual(['dof', 'fog', 'lighting', 'forward'])
  })

  it('culls passes whose outputs nobody reads, and disabled passes', () => {
    const plan = compile([
      ...FRAME,
      pass('orphan', ['depth'], ['junk'], {
        junk: tex(),
      }),
    ], new Set(['clusters']))
    expect(plan.culled).toEqual(['orphan'])
    expect(names(plan.order)).not.toContain('clusters')
    expect(plan.resources.junk).toBeUndefined()
  })

  it('keeps a `keep` pass and what it reads, though nothing reads its outputs', () => {
    const plan = compile([
      ...FRAME,
      {
        ...pass('effect', ['depth'], ['junk'], {
          junk: tex(),
        }),
        keep: true,
      },
    ])
    expect(plan.culled).toEqual([])
    expect(names(plan.order)).toContain('effect')
  })

  it('covers partial 4x4 blocks at quarter resolution', () => {
    expect(textureSize({ format: 'rgba16float', usage: 0x10, scale: 0.25 }, [301, 173], [1, 1])).toEqual([76, 44])
  })

  it('sizes a pow2 mip chain and counts every level', () => {
    const hzb: TextureDecl = {
      format: 'r32float',
      usage: 0x10,
      scale: 0.5,
      pow2: true,
      mips: true,
    }
    expect(textureSize(hzb, [301, 173], [1, 1])).toEqual([256, 128])
    expect(mipCount(hzb, [256, 128])).toBe(9)
    const { bytes } = allocate(compile([
      pass('h', [], ['canvas', 'hzb'], { hzb }),
    ]), [301, 173], [1, 1], {
      texture: () => 0,
      buffer: () => 0,
    })
    // 256×128 + 128×64 + … + 2×1 + 1×1, 4 B each.
    expect(bytes[0]).toBe(4 * (256 * 128 + 128 * 64 + 64 * 32 + 32 * 16 + 16 * 8 + 8 * 4 + 4 * 2 + 2 * 1 + 1))
  })

  it('sizes a fixed-size array texture and counts every layer', () => {
    const maps: TextureDecl = {
      format: 'depth32float',
      usage: 0x10,
      size: [512, 512],
      layers: 4,
    }
    expect(textureSize(maps, [301, 173], [1, 1])).toEqual([512, 512])
    const { bytes } = allocate(compile([
      pass('s', [], ['canvas', 'maps'], { maps }),
    ]), [301, 173], [1, 1], {
      texture: () => 0,
      buffer: () => 0,
    })
    expect(bytes[0]).toBe(4 * 512 * 512 * 4)
  })

  it('fails with the cycle path', () => {
    const decls = {
      a: tex(),
      b: tex(),
    }
    expect(() => compile([
      pass('x', ['a'], ['b'], decls),
      pass('y', ['b'], ['a']),
      pass('out', ['b'], ['canvas']),
    ]))
      .toThrow('graph cycle: x → y → x')
  })

  it('rejects undeclared resources and conflicting declarations', () => {
    expect(() => compile([
      pass('x', ['nope'], ['canvas']),
    ])).toThrow('pass x uses undeclared resource nope')
    expect(() => compile([
      pass('x', [], ['a'], {
        a: tex(),
      }),
      pass('y', ['a'], ['canvas'], {
        a: tex('persistent'),
      }),
    ])).toThrow('declared twice')
  })

  it('aliases transients with disjoint lifetimes and equal descriptors only', () => {
    const plan = compile([
      pass('p1', [], ['a'], {
        a: tex(),
        b: tex(),
        c: tex('transient', 'r32float'),
        h: tex('persistent'),
      }),
      pass('p2', ['a'], ['b', 'h']),
      pass('p3', ['b', 'h'], ['c']),
      pass('p4', ['c'], ['canvas']),
    ])
    const { a, b, c, h } = plan.resources
    expect(a!.slot).not.toBe(b!.slot) // p2 reads a while writing b
    expect(c!.slot).not.toBe(a!.slot) // other format
    expect(plan.slots).toHaveLength(4)
    const reuse = compile([
      pass('p1', [], ['a'], {
        a: tex(),
        b: tex(),
        c: tex(),
      }),
      pass('p2', ['a'], ['b']),
      pass('p3', ['b'], ['c']),
      pass('p4', ['c'], ['canvas']),
    ])
    expect(reuse.resources.a!.slot).toBe(reuse.resources.c!.slot)
    expect(reuse.slots).toHaveLength(2)
    expect(h!.slot).not.toBe(a!.slot)
  })

  it('gives a sampling read-modify-write pass a new version in other memory, and draw-on-top writers the same one', () => {
    const plan = compile([
      pass('draw', [], ['hdr'], {
        hdr: tex(),
      }),
      pass('fog', [], ['hdr']),
      pass('dof', ['hdr'], ['hdr']),
      pass('bloom', ['hdr'], ['hdr']),
      pass('display', ['hdr'], ['canvas']),
    ])
    const { access, resources } = plan
    expect(access.fog!.hdr!.write).toBe('hdr')
    expect(access.dof!.hdr).toEqual({ read: 'hdr', write: 'hdr@1' })
    expect(access.bloom!.hdr).toEqual({ read: 'hdr@1', write: 'hdr@2' })
    expect(access.display!.hdr!.read).toBe('hdr@2')
    expect(resources['hdr@1']!.slot).not.toBe(resources.hdr!.slot)
    expect(resources['hdr@2']!.slot).toBe(resources.hdr!.slot) // ping-pong
  })

  it('swaps history by frame parity: read gets last frame\'s write', () => {
    const plan = compile(FRAME)
    const pool = allocate(plan, [100, 50], [200, 100], {
      texture: (label, _d, size) => ({ label, size }),
      buffer: label => ({ label }),
    })
    expect(pool.write('taa.history', 0)).toBe(pool.read('taa.history', 1))
    expect(pool.write('taa.history', 1)).toBe(pool.read('taa.history', 2))
    expect(pool.read('taa.history', 0)).not.toBe(pool.write('taa.history', 0))
    expect(pool.read('hdr', 0)).toBe(pool.write('hdr', 1))
    expect(pool.buffer('instances')).toEqual({ label: 'graph/instances' })
    expect(pool.write('hdr', 0)).toMatchObject({
      size: [100, 50],
    })
  })

  it('retains only fixed world caches on resize and clears them on reset', () => {
    const plan = compile([
      pass('bake', [], ['field', 'atlas', 'screen'], {
        field: { size: 128, usage: 1, retainOnResize: true },
        atlas: {
          format: 'rgba16float',
          size: [30, 60],
          usage: 1,
          lifetime: 'persistent',
          retainOnResize: true,
        },
        screen: tex('history'),
      }),
      pass('present', ['field', 'atlas', 'screen'], ['canvas']),
    ])
    const make = {
      texture: () => ({}),
      buffer: () => ({}),
    }
    const a = allocate(plan, [100, 50], [100, 50], make)
    const b = allocate(plan, [80, 40], [100, 50], make, a.slots)
    expect(b.buffer('field')).toBe(a.buffer('field'))
    expect(b.read('atlas', 1)).toBe(a.read('atlas', 0))
    expect(b.read('screen', 1)).not.toBe(a.read('screen', 1))
    const reset = allocate(plan, [80, 40], [100, 50], make)
    expect(reset.buffer('field')).not.toBe(b.buffer('field'))
  })

  it('compiles 40 passes in under 1 ms', () => {
    const chain = Array.from({ length: 40 }, (_, i) => pass(`p${i}`, i
      ? [`r${i - 1}`]
      : [], i === 39
      ? ['canvas']
      : [`r${i}`], {
      [`r${i}`]: tex(),
    }))
    compile(chain)
    // Best of 5 batches: parallel test workers preempt single batches; a real regression is slow in every batch.
    const batches = Array.from({ length: 5 }, () => {
      const t0 = performance.now()
      for (let i = 0; i < 10; i++)
        compile(chain)
      return (performance.now() - t0) / 10
    })
    expect(Math.min(...batches)).toBeLessThan(1)
  })
})
