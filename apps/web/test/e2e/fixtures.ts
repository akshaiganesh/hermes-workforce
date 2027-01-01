import { test as base, expect, type Page } from '@playwright/test'
import { Stack } from './stack.ts'

/** `stack` is shared by the tests in one file; `page` starts unpaired; `app` starts paired and in the leader's latest chat.
 *  Any error the browser reports fails the test, unless the test expects it. */
export const test = base.extend<{ app: Page; problems: string[]; allowProblems: boolean }, { stack: Stack }>({
  stack: [async ({}, use) => { const stack = await Stack.start(); await use(stack); await stack.stop() }, { scope: 'worker', timeout: 90_000 }],
  baseURL: async ({ stack }, use) => use(stack.url),
  allowProblems: [false, { option: true }],
  problems: [async ({ page, allowProblems }, use) => {
    const problems: string[] = []
    page.on('pageerror', e => problems.push(String(e)))
    // Chrome logs every 401 answer. An unpaired device gets one by design.
    page.on('console', m => { if (m.type() === 'error' && !/status of 401/.test(m.text())) problems.push(m.text()) })
    await use(problems)
    if (!allowProblems) expect(problems).toEqual([])
  }, { auto: true }],
  app: async ({ page, stack }, use) => { await pair(page, stack); await use(page) },
})
export { expect }

export async function pair(page: Page, stack: Stack, name = 'Test browser') {
  await page.goto(`${stack.url}/pair`)
  await page.getByLabel('Pairing code').fill(await stack.pairingCode())
  await page.getByLabel('Device name').fill(name)
  await page.getByRole('button', { name: 'Pair this device' }).click()
  await expect(page.getByRole('textbox', { name: /^Message / })).toBeVisible()
}
export const connected = (page: Page) => expect(page.getByTestId('connection')).toHaveText('Connected')
