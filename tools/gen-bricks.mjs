// node tools/gen-bricks.mjs: writes the M06 R11 bench scenes (bricks-1m, bricks-occlusion and their -golden variants).
import { writeFileSync } from 'node:fs'

const dir = new URL('../apps/playground/scenes/', import.meta.url)
const r = v => Math.round(v * 1000) / 1000
function wall(points, height, seed, openings) {
  return {
    job: 'bricks',
    args: {
      points,
      height,
      seed,
      ...(openings && { openings }),
    },
  }
}

// From the middle of the front side, so the closing joint is straight. A door, then windows every ~3 m on each 3 m floor.
function house(cx, cz, w, d, h, seed) {
  const [a, b] = [w / 2, d / 2]
  const points = [
    [cx, cz + b],
    [cx + a, cz + b],
    [cx + a, cz - b],
    [cx - a, cz - b],
    [cx - a, cz + b],
    [cx, cz + b],
  ]
  const sides = [
    [0, a],
    [a, d],
    [a + d, w],
    [a + d + w, d],
    [a + 2 * d + w, a],
  ]
  const openings = [
    {
      start: 0.6,
      end: 1.8,
      bottom: 0,
      top: 2.2,
    },
  ]
  for (const [s, len] of sides) {
    const n = Math.max(1, Math.floor(len / 3))
    for (let i = 0; i < n; i++) {
      const c = s + (i + 0.5) * len / n
      if (c < 2.4)
        continue
      for (let f = 0; f < Math.floor(h / 3); f++) {
        openings.push({
          start: r(c - 0.5),
          end: r(c + 0.5),
          bottom: f * 3 + 0.9,
          top: f * 3 + 2.1,
        })
      }
    }
  }
  return wall(points.map(p => p.map(r)), h, seed, openings)
}

function village(n, spacing, size) {
  return Array.from({ length: n * n }, (_, k) =>
    house((Math.floor(k / n) - (n - 1) / 2) * spacing, (k % n - (n - 1) / 2) * spacing, ...size(k), k + 1))
}

// The occluder at z = 0, wider and taller than the hidden walls behind it. Its mortar joints are open, so a plane inside it makes it watertight.
function occlusion(o, h) {
  return {
    entities: [
      {
        mesh: 'plane',
        material: '#9a948a',
        transform: {
          pos: [0, o.height - o.half, -0.03],
          rot: [0.7071068, 0, 0, 0.7071068],
          scale: 2 * o.half,
        },
      },
    ],
    procgen: [
      wall([
        [-o.half, 0],
        [o.half, 0],
      ], o.height, 1),
      ...Array.from({ length: h.count }, (_, i) => wall([
        [-h.half, -h.gap - i * h.spacing],
        [h.half, -h.gap - i * h.spacing],
      ], h.height, i + 2)),
    ],
  }
}

const base = {
  clear: [0, 0, 0, 1],
  passes: ['geometry.cull', 'debug.solids', 'basic.post'],
  sun: {
    direction: [0.5, 1, 0.35],
    intensity: 2.5,
  },
}
function ground(scale) {
  return {
    mesh: 'plane',
    material: '#8a8f96',
    transform: { scale },
  }
}
const inline = v => JSON.stringify(v, null, 1).replace(/\n\s*/g, ' ').replace(/\[ /g, '[').replace(/ \]/g, ']')

// Two-space JSON with one entity or procgen entry per line, as eslint formats it.
function save(name, { entities, procgen, ...rest }) {
  const head = Object.entries(rest).map(([k, v]) => `  "${k}": ${inline(v)}`)
  const list = (k, items) => `  "${k}": [\n${items.map(i => `    ${inline(i)}`).join(',\n')}\n  ]`
  writeFileSync(new URL(`${name}.json`, dir), `{\n${[
    ...head,
    list('entities', entities),
    list('procgen', procgen),
  ].join(',\n')}\n}\n`)
}

const W = [10, 11, 12, 13]
const D = [8, 9, 10]
const H = [6, 6, 9]
save('bricks-1m', {
  ...base,
  camera: {
    mode: 'orbit',
    target: [0, 0, 0],
    yaw: 0.6,
    pitch: -0.6,
    distance: 230,
  },
  entities: [
    ground(220),
  ],
  procgen: village(12, 17, k => [W[k % 4], D[(k * 7) % 3], H[(k * 5) % 3]]),
})
save('bricks-1m-golden', {
  ...base,
  camera: {
    mode: 'orbit',
    target: [0, 1, 0],
    yaw: 0.6,
    pitch: -0.45,
    distance: 20,
  },
  golden: {},
  entities: [
    ground(24),
  ],
  procgen: village(2, 7, k => [[4, 5][k % 2], 3, 3]),
})
const big = occlusion({ half: 30, height: 12 }, {
  half: 25,
  height: 5,
  count: 25,
  gap: 4,
  spacing: 2,
})
save('bricks-occlusion', {
  ...base,
  camera: {
    mode: 'fly',
    position: [0, 1.7, 14],
    yaw: 0,
    pitch: 0,
  },
  entities: [
    ground(160),
    ...big.entities,
  ],
  procgen: big.procgen,
})
const small = occlusion({ half: 5, height: 4 }, {
  half: 4,
  height: 2.5,
  count: 4,
  gap: 1.5,
  spacing: 1,
})
save('bricks-occlusion-golden', {
  ...base,
  camera: {
    mode: 'fly',
    position: [0, 1.7, 7],
    yaw: 0,
    pitch: 0,
  },
  golden: {},
  entities: [
    ground(30),
    ...small.entities,
  ],
  procgen: small.procgen,
})
