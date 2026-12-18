// Vite with COOP/COEP: cross-origin isolation gives 5 µs performance.now() for the profiler.
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

// `isolated: false` serves a host without cross-origin isolation (M24 R3).
export async function serve(port = 8080, { isolated = true } = {}) {
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../apps/playground', import.meta.url)),
    logLevel: port ? 'info' : 'warn',
    server: {
      port,
      // Test and bench pages must not reload when someone saves a file mid-run.
      hmr: port !== 0,
      strictPort: true,
      headers: isolated
        ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
        : {},
    },
  })
  // Shader globs live outside the playground root. Watch for new files as well as edits.
  if (port !== 0)
    server.watcher.add(fileURLToPath(new URL('../packages/engine/shaders', import.meta.url)))
  await server.listen()
  return server
}

if (import.meta.main)
  (await serve()).printUrls()
