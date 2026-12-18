// Shared by golden and bench: a private Vite server plus headless Chromium (new headless, not the shell: it has no WebGPU adapter).
import { chromium } from 'playwright'
import { serve } from './serve.mjs'

// `unsafe` adds --enable-unsafe-webgpu (SwiftShader runs); `pnpm caps` turns it off to probe what users get.
export async function launch(flags = [], { unsafe = true, isolated = true } = {}) {
  const server = await serve(0, { isolated })
  const base = server.resolvedUrls.local[0]
  const browser = await chromium.launch({
    channel: 'chromium',
    args: [
      ...(unsafe
        ? ['--enable-unsafe-webgpu']
        : []),
      ...flags,
    ],
  })
  const errors = []
  return {
    errors,
    base,
    browser,
    async open(query, viewport = { width: 256, height: 256 }, init) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
      if (init)
        await page.addInitScript(...init)
      page.on('console', m => m.type() === 'error' && errors.push(m.text()))
      page.on('pageerror', e => errors.push(e.message))
      await page.goto(`${base}?${new URLSearchParams(query)}`)
      await page.waitForFunction(() => globalThis.__heph && globalThis.__heph.state().status !== 'booting')
      return page
    },
    async close() {
      await browser.close()
      await server.close()
    },
  }
}
