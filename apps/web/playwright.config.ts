import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test/e2e',
  globalSetup: './test/e2e/build.ts',
  // Each worker runs its own Hermes sandbox and backend.
  workers: 4, fullyParallel: false,
  timeout: 60_000, expect: { timeout: 15_000 },
  reporter: 'list', outputDir: '../../node_modules/.cache/workforce-e2e',
  use: { channel: 'chrome', trace: 'retain-on-failure' },
})
