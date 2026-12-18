import type { EntityJson, SceneGpu, WallDesc } from '@heph/engine'
import { box, surfaceColor } from '@heph/engine'

type V = [number, number, number]
export function showcase(world: SceneGpu, mode: 'materials' | 'thin' | 'cottage' | 'cornell') {
  const entities: EntityJson[] = []
  const walls: WallDesc[] = []
  function block(size: V, pos: V, color: string, angle = 0, material = 0, yaw = 0) {
    const key = `block-${size.join('/')}`
    const mesh = world.meshes.names[key] ?? world.meshes.add(box(size), key)
    entities.push({
      mesh,
      material: surfaceColor(color, material),
      transform: {
        pos,
        rot: yaw
          ? [
              0,
              Math.sin(yaw / 2),
              0,
              Math.cos(yaw / 2),
            ]
          : [
              0,
              0,
              Math.sin(angle / 2),
              Math.cos(angle / 2),
            ],
      },
    })
  }
  if (mode === 'materials') {
    for (let i = 0; i < 16; i++) {
      entities.push({
        mesh: 'sphere',
        material: surfaceColor(i < 8
          ? '#d85b36'
          : '#e2af62', i),
        transform: {
          pos: [(i % 8 - 3.5) * 1.05, 1 + Math.floor(i / 8) * 1.4, 0],
        },
      })
    }
    block([12, 0.2, 6], [0, -0.1, 0], '#8c8987')
    return { entities, walls }
  }
  const timber = '#53322a'
  const trim = '#e4bf87'
  block([16, 0.24, 14], [0, -0.15, 0], '#879853')
  block([5, 0.28, 4.2], [0, 0.02, 0], '#9c897a')
  for (let j = 0; j < 20; j++)block([0.195, 0.08, 3.8], [(j - 9.5) * 0.2, 0.19, 0], '#ae7650')
  function tuft(pos: V, scale: number, material: string) {
    entities.push({
      mesh: 'sphere',
      material,
      transform: { pos, scale },
    })
  }
  if (mode === 'cornell') {
    const plaster = '#ede0c6'
    const sage = '#49866a'
    block([4.5, 0.18, 4.2], [0, 2.68, 0], '#d6baa0')
    for (const z of [-2, 2])block([4.5, 2.75, 0.2], [0, 1.375, z], plaster)
    block([0.25, 2.75, 4], [-2.125, 1.375, 0], '#b74b39')
    for (const z of [-1.35, 1.35])block([0.25, 2.75, 1.3], [2.125, 1.375, z], sage)
    block([0.25, 1, 1.4], [2.125, 0.5, 0], sage)
    block([0.25, 0.55, 1.4], [2.125, 2.475, 0], sage)
    block([0.5, 0.09, 1.65], [2, 1, 0], trim)
    for (const z of [-0.7, 0, 0.7])block([0.15, 1.24, 0.055], [1.97, 1.61, z], timber)
    block([0.15, 0.05, 1.42], [1.97, 1.78, 0], timber)
    block([0.2, 0.11, 1.65], [1.97, 2.22, 0], timber)
    for (const z of [-0.65, 0.65])block([4, 0.14, 0.14], [0, 2.53, z], timber)
    for (const x of [-1.97, 1.97])block([0.08, 0.13, 3.8], [x, 0.29, 0], timber)
    block([4, 0.13, 0.08], [0, 0.29, -1.87], timber)
    for (const x of [-1.92, 1.92])block([0.16, 2.4, 0.16], [x, 1.42, -1.82], timber)
    block([4, 0.16, 0.18], [0, 2.49, -1.81], timber)
    // Two neutral receivers for comparing color bleed against contact shading.
    block([0.82, 1.18, 0.8], [-0.98, 0.82, -0.85], plaster, 0, 0, -0.38)
    block([0.86, 0.36, 0.86], [0.52, 0.41, -0.55], plaster, 0, 0, 0.32)
    tuft([0.52, 0.94, -0.55], 0.7, plaster)
    return { entities, walls }
  }
  if (mode === 'cottage') {
    let seed = 3819
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    block([100, 0.25, 100], [0, -0.22, 0], '#83934f')
    for (let i = 0; i < 32; i++) {
      const x = random() * 34 - 17
      const z = -5 - random() * 15
      tuft([x, -3, z], 6 + random() * 5, '#708344')
    }
    for (const [x, z, height] of [
      [-4.1, 1, 3.8],
      [3.6, -3.3, 4],
      [-3, -4, 4.7],
      [-5, 4, 2.4],
      [5, -1, 2.8],
    ] as V[]) {
      block([0.29, height, 0.29], [x, height / 2, z], timber)
      for (let j = 0; j < 16; j++) {
        const a = j * 2.4
        const r = random() * 1.25
        tuft([x + Math.cos(a) * r, height - r * 0.7 + random() * 0.8, z + Math.sin(a) * r], 1.2 + random() * 0.9, [
          '#829b37',
          '#abac39',
          '#558042',
          '#b2b948',
        ][j % 4]!)
      }
    }
    for (let i = 0; i < 11; i++) {
      block([0.12, 0.92, 0.12], [3.8, 0.4, i * 0.52 - 0.7], trim)
    }
    for (const y of [0.28, 0.68])block([0.08, 0.12, 5.3], [3.78, y, 1.9], trim)
    for (let i = 0; i < 120; i++) {
      const x = (random() > 0.5
        ? 1
        : -1) * (0.87 + random() * 2.9)
      const z = 2.28 + random() * 2.9
      const r = random() * 0.48 + 0.14
      tuft([x, 0, z], r, ['#788e33', '#5b812d', '#99ad4b'][i % 3]!)
      if (i % 3 === 0)
        tuft([x, r * 0.51, z], 0.1, ['#fa9553', '#ffcc54', '#ffe6ab'][i % 5 % 3]!)
    }
  }
  const win = {
    start: 0.5,
    end: 1.5,
    bottom: 1,
    top: 2,
  }
  walls.push({
    points: [
      [-2.25, 2],
      [2.25, 2],
    ],
    height: 2.75,
    openings: [
      win,
      {
        start: 1.75,
        end: 2.75,
        bottom: 0,
        top: 2.25,
      },
      { ...win, start: 3, end: 4 },
    ],
  }, {
    points: [
      [-2.25, -2],
      [2.25, -2],
    ],
    height: 2.75,
  })
  for (const s of [-1, 1]) {
    walls.push({
      points: [
        [2.25 * s, -2],
        [2.25 * s, 2],
      ],
      height: 2.75,
      openings: [
        { ...win, start: 1.5, end: 2.5 },
      ],
    })
    for (const z of [-2, 2])block([0.18, 2.85, 0.18], [2.25 * s, 1.4, z], timber)
    block([0.12, 1, 1], [2.25 * s, 1.5, 0], '#ffb345', 0, 15)
    for (const k of [-0.5, 0, 0.5]) {
      block([0.17, 1.12, 0.07], [s * 2.32, 1.5, k], timber)
      block([0.17, 0.07, 1.13], [s * 2.32, 1.5 + k, 0], timber)
    }
    block([0.32, 0.1, 1.25], [s * 2.4, 0.95, 0], trim)
    block([0.18, 2.86, 4.1], [2.25 * s - 0.16 * s, 1.32, 0], '#704733')
    const angle = -s * 0.61
    block([3.35, 0.18, 4.94], [1.33 * s, 3.5, 0], timber, angle)
    for (let j = 0; j < 14; j++) {
      const x = (j + 0.5) * 0.19
      block([0.265, 0.105, 4.96], [s * x, 4.59 - x * 0.70, 0], ['#465460', '#526472', '#445762'][j % 3]!, angle)
    }
    for (const z of [-2.5, 2.5])block([3.46, 0.22, 0.15], [1.33 * s, 3.54, z], trim, angle)
    const x = s * 1.25
    block([1, 0.99, 0.08], [x, 1.5, 2], '#ffb746', 0, 15)
    for (const k of [-0.5, 0, 0.5]) {
      block([0.07, 1.1, 0.14], [x + k, 1.5, 2.08], timber)
      block([1.13, 0.07, 0.14], [x, 1.5 + k, 2.08], timber)
    }
    block([1.27, 0.1, 0.32], [x, 0.95, 2.12], trim)
  }
  for (let j = 0; j < 14; j++)block([4.5 - j * 0.31, 0.125, 3.95], [0, 2.75 + j * 0.12, 0], '#ce976b')
  block([0.16, 1.76, 0.18], [0, 3.59, 2.07], timber)
  for (const s of [-1, 1])block([0.12, 1, 0.15], [s * 0.85, 3.2, 2.08], timber)
  block([4.7, 0.18, 4.2], [0, 2.68, 0], timber)
  block([0.96, 2, 0.16], [0, 1.2, 2], '#365552')
  for (const x of [-0.51, 0.51])block([0.12, 2.2, 0.2], [x, 1.14, 2.08], timber)
  block([1.23, 0.16, 0.28], [0, 2.24, 2.08], trim)
  block([0.09, 0.12, 0.1], [0.31, 1.14, 2.12], '#f4b24c')
  block([0.2, 0.19, 5.14], [0, 4.59, 0], '#374653')
  block([0.64, 2.2, 0.7], [1.23, 4, -0.92], '#9c5240')
  block([0.78, 0.18, 0.84], [1.23, 5.1, -0.92], trim)
  for (let j = 0; j < 8; j++)block([1.24, 0.27 / (1 + j), 0.47], [0.1 * Math.sin(j), 0.02, 2.45 + j * 0.54], '#bea58a')
  if (mode === 'thin') {
    block([0.02, 3, 2], [3, 1.5, 2], '#e8c694')
    block([2, 0.02, 2], [3.98, 3, 2], '#818ca3')
  }
  return { entities, walls }
}
