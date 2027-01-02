import { test as base, expect, type Page } from '@playwright/test'
import { Stack } from './stack.ts'

/** `stack` is shared by the tests in one file; `page` starts empty; `app` starts in the leader's latest chat.
 *  Any error the browser reports fails the test, unless the test expects it. */
export const test = base.extend<{ app: Page; problems: string[]; allowProblems: boolean }, { stack: Stack }>({
  stack: [async ({}, use) => { const stack = await Stack.start(); await use(stack); await stack.stop() }, { scope: 'worker', timeout: 90_000 }],
  baseURL: async ({ stack }, use) => use(stack.url),
  allowProblems: [false, { option: true }],
  problems: [async ({ page, allowProblems }, use) => {
    const problems: string[] = []
    page.on('pageerror', e => problems.push(String(e)))
    page.on('console', m => { if (m.type() === 'error') problems.push(m.text()) })
    await use(problems)
    if (!allowProblems) expect(problems).toEqual([])
  }, { auto: true }],
  app: async ({ page, stack }, use) => { await enter(page, stack); await use(page) },
})
export { expect }

export async function enter(page: Page, stack: Stack) {
  await page.goto(stack.url)
  await expect(page.getByRole('textbox', { name: /^Message / })).toBeVisible()
}
export const connected = (page: Page) => expect(page.getByTestId('connection')).toHaveText('Connected')
