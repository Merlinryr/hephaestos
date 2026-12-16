// pnpm size: gzip sizes of the engine bundles and the wasm, against ROADMAP budgets.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'

const kb = n => +(gzipSync(n).length / 1024).toFixed(2)

// Not lib mode: it inlines the wasm as base64 into the JS. One build per entry set, so shared code lands in shared chunks.
async function chunks(entries) {
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: true,
      assetsInlineLimit: 0,
      rolldownOptions: {
        input: Object.fromEntries(Object.entries(entries).map(([k, v]) => [
          k,
          fileURLToPath(new URL(v, import.meta.url)),
        ])),
        preserveEntrySignatures: 'strict',
      },
    },
  })
  const all = new Map(out.output.filter(c => c.type === 'chunk').map(c => [c.fileName, c]))
  // An entry's code: its chunk plus every chunk it statically imports.
  const files = (name) => {
    const seen = new Set()
    const visit = (f) => {
      if (!seen.has(f)) {
        seen.add(f)
        all.get(f).imports.forEach(visit)
      }
    }
    visit([
      ...all.values(),
    ].find(c => c.isEntry && c.name === name).fileName)
    return seen
  }
  return {
    files,
    code: list => [...list].map(f => all.get(f).code).join(''),
  }
}

const engine = await chunks({ core: '../packages/engine/src/index.ts', debug: '../packages/engine/src/debug/index.ts' })
const core = engine.files('core')
const debugOnly = [
  ...engine.files('debug'),
].filter(f => !core.has(f))
// M05 V6: no agent or debug code reaches production.
const leaked = engine.code(core).includes('__heph')
const gpu = await chunks({ gpu: '../packages/engine/src/gpu/index.ts' })

const rows = [
  [
    'engine core',
    kb(engine.code(core)),
    60,
  ],
  [
    'gpu',
    kb(gpu.code(gpu.files('gpu'))),
    12,
  ],
  [
    'engine debug (lazy chunk, debug-only code)',
    kb(engine.code(debugOnly)),
    30,
  ],
  [
    'wasm',
    kb(readFileSync(new URL('../packages/engine/src/wasm/heph.wasm', import.meta.url))),
    60,
  ],
]
let failed = leaked
if (leaked)
  console.log('✗ engine core contains __heph')
for (const [name, size, budget] of rows) {
  failed ||= size > budget
  console.log(`${size <= budget
    ? '✓'
    : '✗'} ${name}: ${size} KB gz (≤ ${budget})`)
}
process.exit(failed ? 1 : 0)
