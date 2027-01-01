import { defineConfig } from '@playwright/test'

const TEAM = /(team|lab|agents)\.spec\.ts/
export default defineConfig({
  testDir: 'test/e2e',
  globalSetup: './test/e2e/build.ts',
  // Each worker runs its own Hermes sandbox and backend. The whole team is much heavier, so only one of those runs at a time.
  workers: 4, fullyParallel: false,
  projects: [{ name: 'app', testIgnore: TEAM }, { name: 'team', testMatch: TEAM, workers: 1 }],
  timeout: 60_000, expect: { timeout: 15_000 },
  reporter: 'list', outputDir: '../../node_modules/.cache/workforce-e2e',
  use: { channel: 'chrome', trace: 'retain-on-failure' },
})
