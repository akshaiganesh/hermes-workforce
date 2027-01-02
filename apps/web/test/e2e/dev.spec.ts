import { expect, test } from '@playwright/test'
import { connected, enter } from './fixtures.ts'
import { Stack } from './stack.ts'

/** `npm run dev:web` starts a different server from the one the other tests use, and React runs effects twice there. */
test('the development server connects without errors', async ({ page }) => {
  test.setTimeout(90_000)
  const stack = await Stack.start({ mode: 'dev' }), problems: string[] = []
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()) })
  try {
    await enter(page, stack)
    await connected(page)
    expect(problems).toEqual([])
  } finally { await stack.stop() }
})
