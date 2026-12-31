import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['test/unit/**/*.test.ts'], maxWorkers: 6 } },
      // Each file runs a real Hermes gateway in its own sandbox; files run side by side.
      { test: { name: 'hermes', include: ['test/hermes/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 90_000, maxWorkers: 6 } },
    ],
  },
})
