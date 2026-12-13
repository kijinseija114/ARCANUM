import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  // Playwright trace snapshots contain HTML. Writing them during a test must
  // not trigger a full reload of an open workbench with an in-memory draft.
  server: {
    watch: { ignored: ['**/.local/**', '**/test-results/**', '**/playwright-report/**', '**/coverage/**'] },
  },
  // Warm the lazy editor and world in the first dependency scan. A second
  // scan after first paint can invalidate Monaco's in-flight module requests.
  optimizeDeps: {
    entries: ['index.html', 'src/ide/CodeEditor.tsx', 'src/ide/language-service/service.worker.ts',
      'src/rendering/index.ts', 'src/world/index.ts'],
  },
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**'],
    environment: 'node',
  },
})
