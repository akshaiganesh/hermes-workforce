import { connected, expect, test } from './fixtures.ts'

// Failed requests are the point here, and Chrome logs each one.
test.use({ allowProblems: true })
const banner = (page: import('@playwright/test').Page) => page.getByRole('status').filter({ hasText: /connection|offline/i })

test('the backend stops and returns: the app says so and recovers without a reload', async ({ app, stack }) => {
  await connected(app)
  await app.evaluate(() => { (window as any).samePage = true })
  await stack.stopApi()
  let tries = 0
  app.on('websocket', () => { tries++ })
  await expect(banner(app)).toContainText('Lost the connection to the backend')
  await expect.poll(() => tries, { timeout: 30_000 }).toBeGreaterThan(3) // by now it waits long enough for the button to be the quicker way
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
  await app.getByRole('dialog').getByRole('button', { name: 'Account' }).click()
  await expect(app.getByRole('region', { name: 'Signed in devices' })).toContainText('This device')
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
  await expect(app).toHaveURL('/chats/default')
  await stack.startApi()
  await connected(app)
  await expect(app.getByRole('textbox', { name: 'Message Main Hermes' })).toBeVisible()
})

test('a phone that shows the list of Bots says so too', async ({ app, stack }) => {
  await app.setViewportSize({ width: 390, height: 844 })
  await app.goto('/')
  await expect(app.getByRole('navigation', { name: 'Bots' })).toBeVisible()
  await connected(app)
  await stack.stopApi()
  try { await expect(banner(app)).toContainText('Lost the connection to the backend') } finally { await stack.startApi() }
  await connected(app)
})

for (const [width, height] of [[1280, 720], [390, 844]] as const) test(`Bots that cannot be loaded are explained at ${width} px`, async ({ app }) => {
  await app.setViewportSize({ width, height })
  await app.route('**/api/agents', route => route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'The backend failed.' } } }))
  await app.goto('/')
  await expect(app.getByRole('alert')).toContainText('The backend failed.')
  await app.unrouteAll({ behavior: 'ignoreErrors' })
  await app.getByRole('button', { name: 'Try again' }).click()
  await expect(app.getByRole('navigation', { name: 'Bots' }).getByRole('link', { name: 'Main Hermes' })).toBeVisible()
})

test('a message that could not be sent is explained and stays in the box', async ({ app, stack }) => {
  const box = app.getByRole('textbox', { name: 'Message Main Hermes' })
  await connected(app)
  await stack.stopApi()
  await box.fill('Are you there?')
  await app.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(app.getByRole('main').getByRole('alert')).toContainText('The backend is not reachable')
  await expect(box).toHaveValue('Are you there?')
  await stack.startApi()
  await connected(app)
  await app.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(app.getByRole('list', { name: 'Messages' }).locator('[data-role=agent]')).toHaveCount(1, { timeout: 30_000 })
  await expect(app.getByRole('list', { name: 'Messages' }).locator('[data-role=user]')).toHaveCount(1)
  await expect(box).toHaveValue('')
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
