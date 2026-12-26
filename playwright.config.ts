import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const url = process.env.ARCANUM_TEST_URL
const offline = process.env.ARCANUM_OFFLINE === '1'
const baseURL = url ?? 'http://127.0.0.1:43176'
const installedChrome = process.platform === 'win32' &&
  [process.env.ProgramFiles, process.env.LOCALAPPDATA].some(dir =>
    dir && existsSync(join(dir, 'Google/Chrome/Application/chrome.exe')))

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  // Each WebGL scene gets its own browser process, including a fresh GPU
  // service. The village suite also exercises switching scenes in one tab.
  projects: [
    { name: 'workbench', testIgnore: ['**/village.spec.ts', '**/atlas.spec.ts'] },
    { name: 'village', testMatch: ['**/village.spec.ts', '**/atlas.spec.ts'] },
  ],
  timeout: 65_000,
  expect: { timeout: 12_000 },
  reporter: 'list',
  use: {
    baseURL,
    channel: process.env.ARCANUM_BROWSER ?? (installedChrome ? 'chrome' : undefined),
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true },
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--enable-unsafe-swiftshader', ...(offline ? [
      '--disable-extensions', '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=http://127.0.0.1:0',
    ] : [])] },
  },
  webServer: url || offline ? undefined : {
    command: 'npm run preview -- --host 127.0.0.1 --port 43176 --strictPort',
    url: baseURL,
    timeout: 60000,
    reuseExistingServer: false,
  },
})
