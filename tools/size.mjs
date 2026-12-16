// pnpm size: gzip sizes of the engine bundles and the wasm, against ROADMAP budgets.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'

const kb = n => +(gzipSync(n).length / 1024).toFixed(2)

// Not lib mode: it inlines the wasm as base64 into the JS.
async function bundle(entry) {
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: true,
      assetsInlineLimit: 0,
      rolldownOptions: {
        input: fileURLToPath(new URL(entry, import.meta.url)),
        preserveEntrySignatures: 'strict',
      },
    },
  })
  return out.output.filter(c => c.type === 'chunk').map(c => c.code).join('')
}

const rows = [
  [
    'engine core',
    kb(await bundle('../packages/engine/src/index.ts')),
    60,
  ],
  [
    'gpu',
    kb(await bundle('../packages/engine/src/gpu/index.ts')),
    12,
  ],
  [
    'engine debug (agent)',
    kb(await bundle('../packages/engine/src/core/agent.ts')),
    30,
  ],
  [
    'wasm',
    kb(readFileSync(new URL('../packages/engine/src/wasm/heph.wasm', import.meta.url))),
    200,
  ],
]
let failed = false
for (const [name, size, budget] of rows) {
  failed ||= size > budget
  console.log(`${size <= budget
    ? '✓'
    : '✗'} ${name}: ${size} KB gz (≤ ${budget})`)
}
process.exit(failed ? 1 : 0)
