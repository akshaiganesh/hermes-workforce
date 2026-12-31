import { connected, expect, test } from './fixtures.ts'

const PAGES = [
  ['/', 'Home'], ['/chats', 'Chats'], ['/chats/default/abc', 'Chat'], ['/groups/abc', 'Group'], ['/agents', 'Agents'], ['/agents/default', 'Agent'],
  ['/tasks', 'Tasks'], ['/tasks/abc', 'Task'], ['/approvals', 'Approvals'], ['/settings', 'Settings'], ['/nowhere', 'Page not found'],
] as const

for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]] as const) for (const colorScheme of ['light', 'dark'] as const)
  test(`every page fits at ${width} px, ${colorScheme}`, async ({ app }) => {
    await app.setViewportSize({ width, height })
    await app.emulateMedia({ colorScheme })
    for (const [path, title] of PAGES) {
      await app.goto(path)
      await expect(app.getByRole('heading', { level: 1 })).toHaveText(title)
      await expect(app).toHaveTitle(`${title} – Workforce`)
      expect(await app.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} overflows`).toBeLessThanOrEqual(0)
      const nav = await app.getByRole('navigation').boundingBox()
      expect(nav!.y + nav!.height, `${path}: navigation is on screen`).toBeLessThanOrEqual(height)
    }
  })

test('navigation reaches every section, marks where you are and works with Back', async ({ app }) => {
  const nav = app.getByRole('navigation')
  for (const name of ['Chats', 'Agents', 'Tasks', 'Approvals', 'Settings', 'Home']) {
    await nav.getByRole('link', { name }).click()
    await expect(app.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(nav.locator('[aria-current=page]')).toHaveText(name)
  }
  await app.goBack()
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('Settings')
})

test('a chat or task keeps its section marked', async ({ app }) => {
  await app.goto('/groups/abc')
  await expect(app.getByRole('navigation').locator('[aria-current=page]')).toHaveText('Chats')
  await app.goto('/tasks/abc')
  await expect(app.getByRole('navigation').locator('[aria-current=page]')).toHaveText('Tasks')
})

test('unfinished pages say so and show no invented data', async ({ app }) => {
  await app.goto('/tasks')
  await expect(app.getByRole('main')).toContainText('Not built yet')
})

test('a keyboard user can skip the navigation, and focus is visible', async ({ app }) => {
  await app.goto('/agents')
  await connected(app)
  await app.keyboard.press('Tab')
  await expect(app.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await app.keyboard.press('Enter')
  await expect(app.getByRole('main')).toBeFocused()
  await app.getByRole('link', { name: 'Tasks' }).focus()
  await app.keyboard.press('Tab')
  expect(await app.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)).not.toBe('none')
})

test('settings shows the connection as the backend reports it', async ({ app }) => {
  await app.goto('/settings')
  await expect(app.getByText('Hermes', { exact: true }).locator('..')).toContainText('Connected')
})

test('settings warns when Hermes is newer than the version this app was tested with', async ({ app }) => {
  const warning = app.getByText('Hermes was updated after this app was last tested')
  await app.goto('/settings')
  await connected(app)
  await expect(warning).toHaveCount(0)
  await app.route('**/api/me', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), hermesTested: false } }))
  await app.reload()
  await expect(warning).toBeVisible()
  await app.unrouteAll({ behavior: 'ignoreErrors' })
})

test.describe('when a page breaks', () => {
  test.use({ allowProblems: true })
  test('only that page is replaced', async ({ app }) => {
    // The backend never sends this; it stands in for any bug in a page.
    await app.route('**/api/devices', route => route.fulfill({ json: { devices: [{ id: 'x', name: 'Broken', lastSeenAt: 'x' }] } }))
    await app.getByRole('link', { name: 'Settings' }).click()
    await expect(app.getByRole('alert')).toContainText('Something went wrong while showing this page')
    await app.getByRole('link', { name: 'Tasks' }).click()
    await expect(app.getByRole('heading', { level: 1 })).toHaveText('Tasks')
  })
})
