// Vite with COOP/COEP: cross-origin isolation gives 5 µs performance.now() for the profiler.
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

export async function serve(port = 8080) {
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('../apps/playground', import.meta.url)),
    logLevel: port ? 'info' : 'warn',
    server: {
      port,
      // Test and bench pages must not reload when someone saves a file mid-run.
      hmr: port !== 0,
      strictPort: true,
      headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
    },
  })
  await server.listen()
  return server
}

if (import.meta.main)
  (await serve()).printUrls()
