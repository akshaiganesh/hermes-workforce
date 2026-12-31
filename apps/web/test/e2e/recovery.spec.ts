import { connected, expect, test } from './fixtures.ts'

// Failed requests are the point here, and Chrome logs each one.
test.use({ allowProblems: true })
const banner = (page: import('@playwright/test').Page) => page.getByRole('status').filter({ hasText: /connection|offline/i })

test('the backend stops and returns: the app says so and recovers without a reload', async ({ app, stack }) => {
  await connected(app)
  await app.evaluate(() => { (window as any).samePage = true })
  await stack.stopApi()
  await expect(banner(app)).toContainText('Lost the connection to the backend')
  await stack.startApi()
  await app.getByRole('button', { name: 'Retry now' }).click()
  await connected(app)
  await expect(banner(app)).toHaveCount(0)
  expect(await app.evaluate(() => (window as any).samePage)).toBe(true)
})

test('it also recovers by itself', async ({ app, stack }) => {
  await connected(app)
  await stack.stopApi()
  await expect(banner(app)).toBeVisible()
  await stack.startApi()
  await connected(app)
})

test('after a lost connection, what is on screen is loaded again', async ({ app, stack }) => {
  await app.goto('/settings')
  await expect(app.getByRole('listitem').filter({ hasText: 'This device' })).toBeVisible()
  await connected(app)
  await stack.stopApi()
  await expect(banner(app)).toBeVisible()
  const reloaded = app.waitForResponse(r => r.url().endsWith('/api/devices') && r.ok())
  await stack.startApi()
  await reloaded
})

test('Hermes stops and returns: a different message, then recovery', async ({ app, stack }) => {
  await connected(app)
  await stack.hermes.stopGateway()
  await expect(banner(app)).toContainText('Hermes is offline')
  await stack.hermes.startGateway()
  await expect(banner(app)).toHaveCount(0, { timeout: 40_000 })
  await connected(app)
})

test('opened while the backend is down: explained, and it loads once the backend is up', async ({ app, stack }) => {
  await stack.stopApi()
  await app.reload()
  await expect(app.getByRole('alert')).toContainText('The backend is not reachable')
  await expect(app).toHaveURL('/')
  await stack.startApi()
  await connected(app)
})

test('pairing while the backend is down says so and keeps what was typed', async ({ page, stack }) => {
  await page.goto('/pair')
  await page.getByLabel('Pairing code').fill('ABCD-2345')
  await stack.stopApi()
  await page.getByRole('button', { name: 'Pair this device' }).click()
  await expect(page.getByRole('alert')).toContainText('The backend is not reachable')
  await expect(page.getByLabel('Pairing code')).toHaveValue('ABCD-2345')
  await stack.startApi()
})
