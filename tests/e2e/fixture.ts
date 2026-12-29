import { test as base, type BrowserContext } from '@playwright/test'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

export { expect, type Locator, type Page } from '@playwright/test'

// Optional hermetic run. No HTTP server, extensions or external network.
// Intercept requests in every context, including touch and SVG recipients.
export async function isolate(context: BrowserContext) {
  if (process.env.ARCANUM_OFFLINE !== '1') return
  await context.setOffline(true)
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://127.0.0.1:43176') return route.abort('blockedbyclient')
    // Only the specified character models are available in this local test.
    const local = ['/.local/kks-look/avatar.glb', '/.local/kks-elaina/avatar.glb', '/.local/kks/studio.glb', '/.local/kks-v3/sailor.glb']
    if (process.env.ARCANUM_KKS === '1' && local.includes(url.pathname)) {
      const path = join(process.cwd(), url.pathname.slice(1))
      return existsSync(path) ? route.fulfill({ path, contentType: 'model/gltf-binary' }) : route.fulfill({ status: 404 })
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
    if (file !== 'index.html' && file !== 'arcanum.svg' && !/^assets\/[a-zA-Z0-9_.-]+\.(css|js|woff2?|glb|ttf|wasm)$/.test(file)) {
      return route.fulfill({ status: 404 })
    }
    // An optional isolated build lets two offline suites run against
    // different immutable bundles without replacing one another's assets.
    return route.fulfill({ path: join(process.cwd(), process.env.ARCANUM_TEST_DIST ?? 'dist', file) })
  })
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await isolate(context)
    await use(context)
  },
})
