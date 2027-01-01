import type { Page } from '@playwright/test'
import { connected, expect, pair, test } from './fixtures.ts'

test('an unpaired browser is sent to pairing, then on to the page it wanted', async ({ page, stack }) => {
  await page.goto('/agents/default')
  await expect(page).toHaveURL('/pair')
  await page.getByLabel('Pairing code').fill(await stack.pairingCode())
  await page.getByRole('button', { name: 'Pair this device' }).click()
  await expect(page).toHaveURL('/agents/default')
  await connected(page)
})

test('pairing lasts after a reload, and scripts cannot read the token', async ({ app }) => {
  await app.reload()
  await connected(app)
  expect(await app.evaluate(() => [document.cookie, { ...localStorage }, { ...sessionStorage }])).toEqual(['', {}, {}])
  const cookie = (await app.context().cookies()).find(c => c.name === 'workforce_device')
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict' })
  expect(await app.content()).not.toContain(cookie!.value)
})

test('a paired browser has no reason to see the pairing page', async ({ app }) => {
  await app.goto('/pair')
  await expect(app).toHaveURL('/chats/default')
})

test('a wrong code is explained and lets nobody in', async ({ page }) => {
  await page.goto('/pair')
  await page.getByLabel('Pairing code').fill('AAAA-2222')
  await page.getByRole('button', { name: 'Pair this device' }).click()
  await expect(page.getByRole('alert')).toContainText('That code is wrong or has expired')
  await expect(page.getByLabel('Pairing code')).toHaveValue('AAAA-2222')
  await page.goto('/')
  await expect(page).toHaveURL('/pair')
})

test('a code works once', async ({ page, stack, browser }) => {
  const code = await stack.pairingCode()
  const tryIt = async (p: typeof page) => {
    await p.goto(`${stack.url}/pair`)
    await p.getByLabel('Pairing code').fill(code.toLowerCase().replace('-', ' '))
    await p.getByRole('button', { name: 'Pair this device' }).click()
  }
  await tryIt(page)
  await connected(page)
  const second = await browser.newPage()
  await tryIt(second)
  await expect(second.getByRole('alert')).toContainText('wrong or has expired')
  await second.close()
})

test('empty fields are asked for before anything is sent', async ({ page }) => {
  await page.goto('/pair')
  let sent = 0
  page.on('request', r => { if (r.url().endsWith('/api/pair')) sent++ })
  await page.getByRole('button', { name: 'Pair this device' }).click()
  await expect(page.getByLabel('Pairing code')).toBeFocused()
  expect(sent).toBe(0)
})

test('pairing works with the keyboard alone', async ({ page, stack }) => {
  await page.goto('/pair')
  await expect(page.getByLabel('Pairing code')).toBeFocused()
  await page.keyboard.type(await stack.pairingCode())
  await page.keyboard.press('Enter')
  await connected(page)
})

/** The settings, opened from the menu, at the part about this device. */
async function account(app: Page) {
  await app.getByRole('button', { name: 'Account' }).click()
  await app.getByRole('menuitem', { name: 'Settings' }).click()
  await app.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Account' }).click()
  return app.getByRole('region', { name: 'Signed in devices' })
}

test('settings lists devices; signing out another one keeps this one', async ({ app, stack }) => {
  await stack.otherDevice('Old phone')
  const devices = await account(app), row = devices.getByText('Old phone', { exact: true }), out = devices.getByRole('button', { name: 'Sign out Old phone' }), asked = app.getByRole('dialog', { name: 'Sign out Old phone?' })
  await expect(row).toBeVisible()
  await expect(devices.getByText('This device', { exact: true })).toHaveCount(1)
  await out.click()
  await asked.getByRole('button', { name: 'Cancel' }).click()
  await expect(asked).toHaveCount(0)
  await expect(row).toBeVisible()
  await out.click()
  await asked.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(row).toHaveCount(0)
  await expect(app.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await connected(app)
})

test('signing out this browser ends its access', async ({ app }) => {
  await (await account(app)).getByRole('button', { name: 'Sign out this device' }).click()
  await app.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(app).toHaveURL('/pair')
  await app.goto('/settings')
  await expect(app).toHaveURL('/pair')
})

test('the Account menu names this device and signs it out, after asking', async ({ app }) => {
  const button = app.getByRole('button', { name: 'Account' }), asked = app.getByRole('dialog', { name: 'Sign out?' }), leave = async () => { await button.click(); await app.getByRole('menuitem', { name: 'Sign out' }).click() }
  await expect(button).toContainText('Test browser')
  await leave()
  await asked.getByRole('button', { name: 'Cancel' }).click()
  await expect(asked).toHaveCount(0)
  await leave()
  await asked.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(app).toHaveURL('/pair')
})

test('a browser removed from elsewhere returns to pairing at once', async ({ page, stack }) => {
  await pair(page, stack, 'Lost laptop')
  await connected(page)
  const call = await stack.otherDevice('Phone')
  const { devices } = await call('GET', '/api/devices') as { devices: { id: string; name: string }[] }
  await call('DELETE', `/api/devices/${devices.find(d => d.name === 'Lost laptop')!.id}`)
  await expect(page).toHaveURL('/pair', { timeout: 3000 })
})
