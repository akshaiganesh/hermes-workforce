import type { Page } from '@playwright/test'
import { connected, expect, test } from './fixtures.ts'

/** Pages can have a navigation of their own, such as the kinds of chat. */
const sections = (app: Page) => app.getByRole('navigation', { name: 'Main' })
/** Sections that are hidden behind "More" are still in the page. */
const marked = (app: Page) => sections(app).locator('[aria-current=page]').filter({ visible: true })

const PAGES = [
  ['/', 'Home'], ['/chats', 'Chats'], ['/groups', 'Groups'], ['/agents', 'Agents'], ['/agents/default', 'Main Hermes'], ['/agents/new', 'New agent'], ['/tasks', 'Tasks'], ['/tasks/new', 'New task'], ['/goals', 'Goals'], ['/approvals', 'Approvals'],
  ['/memory', 'Memory'], ['/memory/default', 'Main Hermes'], ['/activity', 'Activity'], ['/security', 'Security'], ['/settings', 'Settings'], ['/more', 'More'], ['/nowhere', 'Page not found'],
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
      const nav = await sections(app).boundingBox()
      expect(nav!.y + nav!.height, `${path}: navigation is on screen`).toBeLessThanOrEqual(height)
    }
  })

test('navigation reaches every section, marks where you are and works with Back', async ({ app }) => {
  const nav = sections(app)
  for (const name of ['Chats', 'Tasks', 'Approvals', 'Agents', 'Memory', 'Activity', 'Security', 'Settings', 'Home']) {
    await nav.getByRole('link', { name }).click()
    await expect(app.getByRole('heading', { level: 1 })).toHaveText(name)
    await expect(marked(app)).toHaveText(name)
  }
  await app.goBack()
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('Settings')
})

test('on a phone the other sections are behind More', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 844 })
  await sections(app).getByRole('link', { name: 'More' }).click()
  await app.getByRole('main').getByRole('link', { name: 'Memory' }).click()
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('Memory')
  await expect(marked(app)).toHaveText('More')
})

test('a Hermes without a workforce: pages that need one say so, and the backend refuses', async ({ app }) => {
  for (const path of ['/goals', '/groups', '/tasks/new']) { await app.goto(path); await expect(app.getByRole('main')).toContainText('No workforce here') }
  await app.getByRole('link', { name: 'New agent' }).click(); await expect(app.getByRole('main')).toContainText('No agent can be created right now'); await expect(app.getByRole('button', { name: 'Create agent' })).toBeDisabled()
  await app.goto('/security')
  await expect(app.getByRole('main')).toContainText('This Hermes has no guard')
  const refused = await app.request.post('/api/goals', { headers: { origin: new URL(app.url()).origin }, data: { requestId: crypto.randomUUID(), text: 'Try' } })
  expect([refused.status(), (await refused.json()).error.code]).toEqual([503, 'guard_unhealthy'])
})

test('chatting works without a workforce, and the chat is found again', async ({ app }) => {
  await app.goto('/chats')
  await app.getByRole('button', { name: 'New chat' }).click()
  await app.getByRole('textbox', { name: 'Message Main Hermes' }).fill('Good morning')
  await app.keyboard.press('Enter')
  await expect(app.getByRole('list', { name: 'Messages' }).locator('[data-role=agent]')).toHaveCount(1, { timeout: 30_000 })
  await app.getByRole('button', { name: 'Chat details' }).click()
  await app.getByRole('button', { name: 'Rename' }).click()
  await app.getByRole('dialog').getByLabel('Name').fill('Morning')
  await app.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('Morning')
  await app.getByRole('button', { name: 'Archive' }).click()
  await expect(app.getByRole('button', { name: 'Restore' })).toBeVisible()
  await app.goto('/chats')
  await expect(app.getByRole('main').getByRole('link', { name: 'Morning' })).toHaveCount(0)
  await app.getByLabel('Show').selectOption({ label: 'Archived chats' })
  await expect(app.getByRole('main').getByRole('link', { name: 'Morning' })).toBeVisible()
})

test.describe('an address that leads nowhere', () => {
  test.use({ allowProblems: true }) // Chrome logs the 404
  for (const [path, title, section] of [['/chats/default/abc', 'Chat', 'Chats'], ['/groups/abc', 'Group', 'Chats'], ['/tasks/abc', 'Task', 'Tasks'], ['/goals/abc', 'Goal', 'Tasks']] as const)
    test(`${path} says so and keeps its section marked`, async ({ app }) => {
      await app.goto(path)
      await expect(app.getByRole('heading', { level: 1 })).toHaveText(title)
      await expect(app.getByRole('main').getByRole('alert')).toBeVisible()
      await expect(marked(app)).toHaveText(section)
    })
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

test('menus, search and shortcuts work from the keyboard, and the look survives a reload', async ({ app }) => {
  await connected(app)
  const add = app.getByRole('button', { name: 'Add', exact: true }), menu = app.getByRole('menu'), rail = async () => (await app.getByRole('navigation', { name: 'Main' }).boundingBox())!.width
  await add.focus(); await app.keyboard.press('Enter')
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await app.keyboard.press('ArrowDown'); await expect(menu.getByRole('menuitem').nth(1)).toBeFocused()
  await app.keyboard.press('Escape'); await expect(menu).toHaveCount(0); await expect(add).toBeFocused()
  await app.keyboard.press('Control+k'); await app.keyboard.type('memory'); await app.keyboard.press('Enter')
  await expect(app.getByRole('heading', { level: 1 })).toHaveText('Memory'); await expect(app.getByRole('dialog')).toHaveCount(0)
  const wide = await rail(); await app.keyboard.press('Control+b'); await expect.poll(rail).toBeLessThan(wide / 2)
  await app.goto('/settings'); await app.getByText('Dark', { exact: true }).click(); await app.reload()
  await expect.poll(rail).toBeLessThan(wide / 2); expect(await app.evaluate(() => document.documentElement.style.colorScheme)).toBe('dark')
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
