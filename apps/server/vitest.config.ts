import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['test/unit/**/*.test.ts'], maxWorkers: 6 } },
      // Each file runs a real Hermes gateway in its own sandbox. One at a time: several starting together are too slow and too hot for a laptop.
      { test: { name: 'hermes', include: ['test/hermes/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 90_000, fileParallelism: false } },
      // Real browsers in their real sandbox, on websites that exist only in the test. `npm run test:browser`.
      { test: { name: 'browser', include: ['test/browser/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 30_000, maxWorkers: 2 } },
      // Questions about Hermes itself that the design depends on. Repeat them after every Hermes update: `npm run test:proofs`.
      { test: { name: 'proofs', include: ['test/proofs/**/*.test.ts'], testTimeout: 90_000, hookTimeout: 90_000, fileParallelism: false } },
      // One specialist on a real model, which costs money. Never part of another command; see test/real/one-bot.test.ts.
      { test: { name: 'real', include: ['test/real/**/*.test.ts'], testTimeout: 600_000, hookTimeout: 90_000, fileParallelism: false } },
      // The final guard with the real backend. One Hermes at a time: these are heavy. Not part of `npm test`; run with `npm run test:guard`.
      { test: { name: 'guard', include: ['test/guard/**/*.test.ts'], testTimeout: 90_000, hookTimeout: 90_000, fileParallelism: false } },
    ],
  },
})
