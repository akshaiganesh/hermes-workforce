import type { Page } from '@playwright/test'
import { connected, expect, test } from './fixtures.ts'

const bots = (app: Page) => app.getByRole('navigation', { name: 'Bots' }), lead = (app: Page) => bots(app).getByRole('link', { name: 'Main Hermes', exact: true })
const title = (app: Page) => app.getByRole('heading', { level: 1 }), back = (app: Page) => app.getByRole('link', { name: 'Back to all Bots' }), message = (app: Page) => app.getByRole('textbox', { name: 'Message Main Hermes' })
const settings = (app: Page) => app.getByRole('dialog', { name: 'Settings', exact: true }), part = async (app: Page, name: string) => { await settings(app).getByRole('navigation', { name: 'Settings' }).getByRole('button', { name }).click(); await expect(settings(app).getByRole('heading', { level: 2 })).toHaveText(name) }
const phone = { width: 390, height: 844 }, CHAT = /\/chats\/default(\/[^/]+)?$/
const fits = async (app: Page, what: string) => expect(await app.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${what} overflows`).toBeLessThanOrEqual(0)

const PAGES = [
  ['/home', 'Home'], ['/chats', 'Chats'], ['/chats/default', 'Main Hermes'], ['/groups', 'Groups'], ['/agents', 'Agents'], ['/agents/default', 'Main Hermes'], ['/agents/default/edit', 'Main Hermes'], ['/tasks', 'Tasks'], ['/tasks/new', 'New task'], ['/goals', 'Goals'], ['/approvals', 'Approvals'],
  ['/memory', 'Memory'], ['/memory/default', 'Main Hermes'], ['/activity', 'Activity'], ['/security', 'Security'], ['/more', 'More'], ['/nowhere', 'Page not found'],
] as const

for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]] as const) for (const colorScheme of ['light', 'dark'] as const)
  test(`every page fits at ${width} px, ${colorScheme}`, async ({ app }) => {
    test.setTimeout(120_000)
    await app.setViewportSize({ width, height })
    await app.emulateMedia({ colorScheme })
    for (const [path, name] of PAGES) {
      await app.goto(path)
      await expect(title(app)).toHaveText(name)
      await expect(app).toHaveTitle(name)
      await fits(app, path)
      // A phone shows either the list or one page with a way back to the list.
      await expect(bots(app)).toBeVisible({ visible: width > 640 })
      await expect(width > 640 ? app.getByRole('button', { name: 'Account' }) : back(app), `${path}: a way on is on screen`).toBeInViewport({ ratio: 1 })
    }
    await app.goto('/agents/new'); const made = app.getByRole('dialog', { name: 'Create new Bot' }); await expect(made.getByLabel('Name')).toBeFocused(); await fits(app, 'New Bot')
    for (const name of ['Close', 'Cancel', 'Create', 'Snowflake', 'Gray']) await expect(made.getByRole('button', { name, exact: true }), `${name} is on screen`).toBeInViewport({ ratio: 1 })
    await app.goto('/settings')
    for (const name of ['General', 'Account', 'Usage', 'Bot', 'Permissions', 'Vault']) {
      await part(app, name)
      await fits(app, `Settings, ${name}`)
      await expect(settings(app).getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 })
    }
  })

test('the app opens the chat with its leader, marks where you are and works with Back', async ({ app }) => {
  await app.goto('/')
  await expect(app).toHaveURL(CHAT)
  await expect(title(app)).toHaveText('Main Hermes')
  await expect(lead(app)).toHaveAttribute('aria-current', 'page')
  await app.goto('/agents')
  await expect(title(app)).toHaveText('Agents')
  await expect(lead(app)).not.toHaveAttribute('aria-current')
  await app.goBack()
  await expect(title(app)).toHaveText('Main Hermes')
  await app.goForward()
  await lead(app).click()
  await expect(message(app)).toBeVisible()
})

test('the pages outside the present interface are listed at /more alone, and each one still opens', async ({ app }) => {
  const list = app.getByRole('list', { name: 'More pages' }), names = ['Home', 'Chats', 'Tasks', 'Approvals', 'Agents', 'Memory', 'Activity', 'Security']
  await expect(app.locator('a[href="/more"]')).toHaveCount(0)
  for (const name of names) {
    await expect(app.getByRole('link', { name, exact: true })).toHaveCount(0)
    await app.goto('/more')
    await list.getByRole('link', { name, exact: true }).click()
    await expect(title(app)).toHaveText(name)
  }
  await app.goBack()
  await expect(title(app)).toHaveText('More')
  await list.getByRole('link', { name: 'Settings' }).click()
  await expect(settings(app)).toBeVisible()
})

test('on a phone there is either the list of Bots or one chat', async ({ app }) => {
  await app.setViewportSize(phone)
  await app.goto('/')
  await expect(lead(app)).toBeVisible()
  await expect(app.getByRole('main')).toBeHidden()
  await expect(app).toHaveURL('/')
  await fits(app, 'The list')
  await lead(app).click()
  await expect(message(app)).toBeInViewport({ ratio: 1 })
  await expect(bots(app)).toBeHidden()
  await back(app).click()
  await expect(lead(app)).toBeVisible()
  await app.getByRole('button', { name: 'Account' }).click()
  await app.getByRole('menuitem', { name: 'Settings' }).click()
  await expect(settings(app)).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(settings(app)).toHaveCount(0)
})

test('a Hermes without a workforce: pages that need one say so, and the backend refuses', async ({ app }) => {
  for (const path of ['/goals', '/groups', '/tasks/new']) { await app.goto(path); await expect(app.getByRole('main')).toContainText('No workforce here') }
  const made = app.getByRole('dialog', { name: 'Create new Bot' }); await app.getByRole('button', { name: 'New Bot' }).click(); await expect(made.getByRole('alert')).toContainText('No Bot can be created right now'); await made.getByLabel('Name').fill('Somebody'); await expect(made.getByRole('button', { name: 'Create' })).toBeDisabled(); await app.keyboard.press('Escape'); await expect(made).toHaveCount(0)
  await app.getByRole('button', { name: 'Search' }).click(); await app.getByRole('option', { name: 'New group chat' }).click()
  const group = app.getByRole('dialog', { name: 'New group chat' }); await expect(group).toContainText('There are no specialists in this Hermes yet'); await expect(group.getByRole('button', { name: 'Create group chat' })).toBeDisabled()
  await app.goto('/security')
  await expect(app.getByRole('main')).toContainText('This Hermes has no guard')
  const refused = await app.request.post('/api/goals', { headers: { origin: new URL(app.url()).origin }, data: { requestId: crypto.randomUUID(), text: 'Try' } })
  expect([refused.status(), (await refused.json()).error.code]).toEqual([503, 'guard_unhealthy'])
})

test('chatting works without a workforce, and the chat is found again, also in the archive', async ({ app }) => {
  await app.goto('/chats/default')
  await message(app).fill('Good morning')
  await app.keyboard.press('Enter')
  await expect(app.getByRole('list', { name: 'Messages' }).locator('[data-role=agent]')).toHaveCount(1, { timeout: 30_000 })
  await expect(app.getByRole('list', { name: 'Messages' }).locator('[data-role=user]')).toContainText('Good morning')
  await expect(app).toHaveURL(/\/chats\/default\/[^/]+$/)
  const chat = new URL(app.url()).pathname
  await app.goto('/')
  await expect(app).toHaveURL(chat)
  await app.getByRole('button', { name: 'View conversation details' }).click()
  await app.getByRole('tab', { name: 'Library' }).click()
  await expect(app.getByRole('list', { name: 'Chats with this Bot' }).locator('[aria-current=true]')).toHaveAttribute('href', chat)
  // Chats have no buttons for a name or the archive any more. The list at /chats still shows what has one.
  const change = async (data: object) => expect((await app.request.patch(`/api/agents/default/conversations/${chat.split('/').at(-1)}`, { headers: { origin: new URL(app.url()).origin }, data: { requestId: crypto.randomUUID(), ...data } })).ok()).toBe(true)
  await change({ title: 'Morning' })
  await app.goto('/chats')
  const found = app.getByRole('list', { name: 'Chats', exact: true }).getByRole('link', { name: 'Morning' })
  await expect(found).toBeVisible()
  await change({ archived: true })
  await app.reload()
  await expect(app.getByRole('main').getByText('No chats yet').or(app.getByRole('list', { name: 'Chats', exact: true }))).toBeVisible()
  await expect(found).toHaveCount(0)
  await app.getByLabel('Show').selectOption({ label: 'Archived chats' })
  await expect(found).toBeVisible()
  await app.getByRole('button', { name: 'Restore Morning' }).click()
  await expect(found).toHaveCount(0)
  await app.getByLabel('Show').selectOption({ label: 'Current chats' })
  await found.click()
  await expect(app).toHaveURL(chat)
})

test.describe('an address that leads nowhere', () => {
  test.use({ allowProblems: true }) // Chrome logs the 404
  for (const [path, name, marked] of [['/chats/default/abc', 'Chat', 1], ['/groups/abc', 'Group', 0], ['/tasks/abc', 'Task', 0], ['/goals/abc', 'Goal', 0]] as const)
    test(`${path} says so and the way to the Bots stays`, async ({ app }) => {
      await app.goto(path)
      await expect(title(app)).toHaveText(name)
      await expect(app.getByRole('main').getByRole('alert')).toBeVisible()
      await expect(bots(app).locator('[aria-current=page]')).toHaveCount(marked)
      await lead(app).click()
      await expect(message(app)).toBeVisible()
    })
})

test('a keyboard user can skip the navigation, and focus is visible', async ({ app }) => {
  await app.goto('/agents')
  await connected(app)
  await app.keyboard.press('Tab')
  await expect(app.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await app.keyboard.press('Enter')
  await expect(app.getByRole('main')).toBeFocused()
  const ring = () => app.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)
  await app.getByRole('button', { name: 'Search' }).focus()
  await app.keyboard.press('Tab'); await expect(app.getByRole('button', { name: 'New Bot' })).toBeFocused(); expect(await ring()).not.toBe('none')
  await app.keyboard.press('Tab'); await expect(lead(app)).toBeFocused(); expect(await ring()).not.toBe('none')
})

test('menus, search and shortcuts work from the keyboard, and the look survives a reload', async ({ app }) => {
  await connected(app)
  const account = app.getByRole('button', { name: 'Account' }), menu = app.getByRole('menu'), width = async () => (await bots(app).boundingBox())!.width
  await account.focus(); await app.keyboard.press('Enter')
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await app.keyboard.press('ArrowDown'); await expect(menu.getByRole('menuitem').nth(1)).toBeFocused()
  await app.keyboard.press('m'); await app.keyboard.press('ArrowRight'); await expect(app.getByRole('menuitem', { name: 'Changelog' })).toBeFocused()
  await app.keyboard.press('ArrowLeft'); await expect(menu.getByRole('menuitem', { name: 'More' })).toBeFocused()
  await app.keyboard.press('Escape'); await expect(menu).toHaveCount(0); await expect(account).toBeFocused()
  await app.keyboard.press('Control+k'); await app.keyboard.type('new bot'); await app.keyboard.press('Enter')
  await expect(app.getByRole('dialog', { name: 'Create new Bot' }).getByLabel('Name')).toBeFocused(); await app.keyboard.press('Escape'); await expect(app.getByRole('dialog')).toHaveCount(0)
  await app.keyboard.press('Alt+1'); await expect(title(app)).toHaveText('Main Hermes')
  await app.keyboard.press('Control+Alt+b'); await expect(app.getByRole('complementary', { name: 'Conversation details' })).toBeVisible(); await app.keyboard.press('Control+Alt+b'); await expect(app.getByRole('complementary')).toHaveCount(0)
  await account.focus(); await app.keyboard.press('Control+i'); await expect(message(app)).toBeFocused()
  await app.keyboard.press('Control+/'); await expect(app.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible(); await app.keyboard.press('Escape'); await expect(app.getByRole('dialog')).toHaveCount(0)
  const wide = await width(); await app.keyboard.press('Control+b'); await expect.poll(width).toBeLessThan(wide / 2)
  await app.keyboard.press('Control+,'); await expect(settings(app)).toBeVisible(); await app.keyboard.press('Escape'); await expect(settings(app)).toHaveCount(0)
  await app.reload(); await expect(bots(app)).toBeVisible(); await expect.poll(width).toBeLessThan(wide / 2)
})

test('the theme can be chosen in the settings and survives a reload', async ({ app }) => {
  const theme = settings(app).getByRole('button', { name: /^Theme/ }), scheme = () => app.evaluate(() => document.documentElement.style.colorScheme)
  await app.goto('/settings')
  await theme.click()
  await app.getByRole('menuitemradio', { name: 'Dark' }).click({ timeout: 10_000 })
  await expect(theme).toHaveAccessibleName('Theme, Dark')
  await app.reload(); await expect(bots(app)).toBeVisible(); expect(await scheme()).toBe('dark')
})

test('a closed dialog gives the focus back', async ({ app }) => {
  const from = app.getByRole('button', { name: 'Search' })
  for (const [keys, name] of [['Control+,', 'Settings'], ['Control+/', 'Keyboard shortcuts'], ['Control+k', 'Search']] as const) {
    const dialog = app.getByRole('dialog', { name, exact: true })
    await from.focus(); await app.keyboard.press(keys); await expect(dialog).toBeVisible()
    await app.keyboard.press('Escape'); await expect(dialog).toHaveCount(0)
    await expect.soft(from, `after ${name}`).toBeFocused({ timeout: 3000 })
  }
})

test('a dialog that a menu opened gives the focus back to its button', async ({ app }) => {
  const account = app.getByRole('button', { name: 'Account' })
  for (const [keys, name] of [[['s'], 'Settings'], [['m', 'ArrowRight', 'k'], 'Keyboard shortcuts']] as const) {
    await account.focus(); await app.keyboard.press('Enter'); await expect(app.getByRole('menuitem').first()).toBeFocused()
    for (const key of keys) await app.keyboard.press(key)
    await app.keyboard.press('Enter'); await expect(app.getByRole('dialog', { name })).toBeVisible()
    await app.keyboard.press('Escape'); await expect(app.getByRole('dialog')).toHaveCount(0); await expect(account).toBeFocused()
  }
})

test('a choice in the settings works with the keyboard, and Escape closes only its list', async ({ app }) => {
  const theme = settings(app).getByRole('button', { name: /^Theme/ })
  await app.keyboard.press('Control+,'); await theme.focus(); await app.keyboard.press('Enter'); await expect(app.getByRole('menuitemradio').first()).toBeFocused()
  await app.keyboard.press('Escape'); await expect(app.getByRole('menu')).toHaveCount(0); await expect(settings(app)).toBeVisible(); await expect(theme).toBeFocused()
  await app.keyboard.press('Enter'); await app.keyboard.press('ArrowUp'); await app.keyboard.press('Enter'); await expect(theme).toHaveAccessibleName('Theme, Dark')
  await part(app, 'Vault'); await settings(app).getByRole('tab', { name: 'All' }).focus(); await app.keyboard.press('ArrowRight'); await expect(settings(app).getByRole('tab', { name: 'Logins' })).toBeFocused(); await expect(settings(app).getByRole('tab', { name: 'Logins' })).toHaveAttribute('aria-selected', 'true')
})

test('where the details cover the chat, they take the focus, give it back and close with the next page', async ({ app }) => {
  await app.setViewportSize({ width: 900, height: 800 })
  const open = app.getByRole('button', { name: 'View conversation details' }), details = app.getByRole('complementary', { name: 'Conversation details' })
  await open.click(); await expect(details).toBeFocused(); await app.keyboard.press('Escape'); await expect(details).toHaveCount(0); await expect(open).toBeFocused()
  await open.click(); await expect(details).toBeVisible(); await details.getByRole('button', { name: 'Manage' }).click(); await expect(details).toHaveCount(0); await expect(app).toHaveURL(/\/agents\/default\/edit$/); await app.keyboard.press('Escape'); await expect(app).toHaveURL(CHAT); await expect(details).toHaveCount(0)
})

test('a face is chosen beside the chat or on the page of the Bot, stays after a reload, and can be taken back', async ({ app }) => {
  await app.getByRole('button', { name: 'View conversation details' }).click(); const face = app.getByRole('button', { name: 'Edit avatar' }), picker = app.getByRole('dialog', { name: 'Edit avatar' }), ink = () => lead(app).locator('svg').first().evaluate(s => (s as SVGElement).style.color)
  await face.click(); await picker.getByRole('button', { name: 'Red' }).click(); expect(await ink()).toContain('red'); await picker.getByRole('button', { name: 'Snowflake' }).click(); await expect(picker.getByRole('button', { name: 'Red' })).toBeDisabled(); await picker.getByRole('button', { name: 'Heart' }).click()
  await picker.getByRole('tab', { name: 'Upload' }).click(); await picker.getByRole('button', { name: 'Browse files' }).click(); await expect(app.getByText('Uploading an image is not available yet')).toBeVisible()
  await app.keyboard.press('Escape'); await expect(picker).toHaveCount(0); await expect(face).toBeFocused(); await expect(app.getByRole('complementary')).toBeVisible()
  await app.goto('/agents/default/edit'); await face.click(); await expect(picker.getByRole('button', { name: 'Heart' })).toHaveAttribute('aria-pressed', 'true'); await picker.getByRole('button', { name: 'Reset' }).click(); await expect(picker.getByRole('button', { name: 'Blob' })).toHaveAttribute('aria-pressed', 'true'); expect(await ink()).toContain('lead')
  await title(app).click(); await expect(picker).toHaveCount(0)
})

// The backend of this file has no team, so what waits is made up here. The tests of the team use real tasks.
test('a face follows the pointer with its eyes, on its row and alone, and not for whoever asked for less motion', async ({ app }) => {
  const eyes = (face: ReturnType<Page['locator']>) => face.evaluate(svg => { const at = [...svg.querySelectorAll('path[d^="M"]')].slice(-2).map(e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }), box = svg.getBoundingClientRect(); return { x: ((at[0]![0]! + at[1]![0]!) / 2 - box.x) / box.width, y: ((at[0]![1]! + at[1]![1]!) / 2 - box.y) / box.height } })
  const look = async (face: ReturnType<Page['locator']>, x: number, y: number) => { const box = (await face.boundingBox())!; await app.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 3 }); await app.waitForTimeout(700); return eyes(face) }
  await app.goto('/chats/default')
  for (const face of [lead(app).locator('svg').first(), app.getByRole('main').locator('svg[width="72"]')]) {
    const left = await look(face, 0.05, 0.5), right = await look(face, 0.95, 0.5), up = await look(face, 0.5, 0.05), down = await look(face, 0.5, 0.95)
    expect(right.x - left.x).toBeGreaterThan(0.25); expect(down.y - up.y).toBeGreaterThan(0.2)
  }
  await app.emulateMedia({ reducedMotion: 'reduce' }); const face = lead(app).locator('svg').first(); expect(await look(face, 0.05, 0.5)).toEqual(await look(face, 0.95, 0.5))
})
test('what waits for the user is in the chat of the agent: a task that failed, and a request from a group', async ({ app }) => {
  const task = { id: 't1', title: 'Count the clinics', body: 'Count them all', status: 'blocked', state: 'failed', needsYou: true, blockReason: 'The page did not load', assigneeId: 'gone', createdBy: null, conversationId: null, priority: 0, summary: null, createdAt: 1, startedAt: 1, completedAt: null }
  const decision = { id: 'd1', agentId: 'default', conversationId: null, groupId: 'g1', taskId: null, kind: 'approval', state: 'pending', action: 'Read a file', args: null, details: null, reason: '', why: '', consequence: 'It reads the file.', choices: ['once', 'deny'], multiSelect: false, hidden: false, createdAt: 1, expiresAt: null, endedAt: null, answer: null, answeredBy: null }
  const started: unknown[] = []
  await app.route('**/api/tasks?*', route => route.fulfill({ json: { tasks: [task] } }))
  await app.route('**/api/tasks/t1', route => route.fulfill({ json: { ...task, digest: 'abc', result: null, resultChecked: null, parents: [], children: [], note: null, memoryUsed: [], comments: [], events: [], runs: [] } }))
  await app.route('**/api/tasks/t1/start', route => { started.push(route.request().postDataJSON()); return route.fulfill({ json: { ...task, state: 'ready' } }) })
  await app.route('**/api/decisions', route => route.fulfill({ json: { decisions: [decision] } }))
  await app.goto('/chats/default')
  await expect(bots(app).getByRole('link', { name: 'Main Hermes, needs attention' })).toBeVisible()
  const card = app.getByRole('article', { name: 'Task: Count the clinics' }); await expect(card).toContainText('The page did not load'); await card.getByText('What it says').or(card.getByText('What gone is told')).click(); await expect(card).toContainText('Count them all')
  await card.getByRole('button', { name: 'Try again' }).click(); await expect.poll(() => started).toEqual([{ digest: 'abc' }])
  const asked = app.getByRole('article', { name: 'Approval for Main Hermes' }); await expect(asked.getByRole('link', { name: 'Group' })).toHaveAttribute('href', '/groups/g1'); await expect(asked.getByRole('button', { name: 'Approve once' })).toBeEnabled()
  await app.unrouteAll({ behavior: 'ignoreErrors' })
})

test('a small sidebar can be opened with the mouse, and a phone never has one', async ({ app }) => {
  const width = async () => (await bots(app).boundingBox())!.width, grip = app.getByRole('separator', { name: 'Width of the sidebar' })
  await app.keyboard.press('Control+b'); await expect.poll(width).toBeLessThan(100)
  await app.setViewportSize(phone); await app.goto('/'); await expect.poll(width).toBeGreaterThan(300); await app.setViewportSize({ width: 1280, height: 720 }); await expect(app).toHaveURL(/\/chats\/default/)
  const at = (await grip.boundingBox())!; await app.mouse.move(at.x + 2, 300); await app.mouse.down(); await app.mouse.move(at.x + 60, 300, { steps: 4 }); await app.mouse.up(); await expect.poll(width).toBeGreaterThan(200)
})

test('a Bot can be unpinned and hidden, and the search brings it back', async ({ app }) => {
  const choose = async (name: string) => { await lead(app).click({ button: 'right' }); await app.getByRole('menuitem', { name }).click() }
  await expect(app.getByRole('list', { name: 'Pinned' }).getByRole('link', { name: 'Main Hermes' })).toBeVisible()
  await choose('Unpin'); await expect(app.getByRole('list', { name: 'Others' }).getByRole('link', { name: 'Main Hermes' })).toBeVisible(); await expect(app.getByRole('list', { name: 'Pinned' })).toHaveCount(0)
  await choose('Hide from sidebar'); await expect(lead(app)).toHaveCount(0)
  await app.reload(); await expect(title(app)).toHaveText('Main Hermes'); await expect(lead(app)).toHaveCount(0)
  await app.keyboard.press('Control+k'); await app.keyboard.type('main hermes'); await app.keyboard.press('Enter'); await expect(lead(app)).toBeVisible()
})

test('a button with nothing behind it says so, also inside the settings', async ({ app }) => {
  const words = (what: string) => `${what} is not available yet`
  await app.getByRole('button', { name: 'Connect apps' }).click(); await expect(app.getByText(words('Connecting apps'))).toBeInViewport({ ratio: 1 })
  await expect(app.getByText(words('Connecting apps'))).toHaveCount(0)
  await app.keyboard.press('Control+,'); await settings(app).getByRole('button', { name: 'Check for updates' }).click(); await expect(settings(app).getByRole('status').getByText(words('Checking for updates'))).toBeInViewport({ ratio: 1 })
})

test('settings shows the connection as the backend reports it', async ({ app }) => {
  await app.goto('/settings')
  await part(app, 'Account')
  await expect(settings(app).getByRole('region', { name: 'Connection' }).getByText('Hermes', { exact: true }).locator('..')).toContainText('Connected')
})

test('settings warns when Hermes is newer than the version this app was tested with', async ({ app }) => {
  const warning = settings(app).getByText('Hermes was updated after this app was last tested')
  await app.goto('/settings')
  await connected(app)
  await expect(settings(app).getByText('This app was tested with your version')).toBeVisible()
  await expect(warning).toHaveCount(0)
  await app.route('**/api/me', async route => route.fulfill({ json: { ...await (await route.fetch()).json(), hermesTested: false } }))
  await app.goto('/settings')
  await expect(warning).toBeVisible()
  await app.unrouteAll({ behavior: 'ignoreErrors' })
})

test.describe('when a page breaks', () => {
  test.use({ allowProblems: true })
  // The backend never sends these; they stand in for any bug in a page.
  test('only that page is replaced', async ({ app }) => {
    await app.route('**/api/activity*', route => route.fulfill({ json: { items: [null], older: null } }))
    await app.goto('/activity')
    await expect(app.getByRole('alert')).toContainText('Something went wrong while showing this page')
    await lead(app).click()
    await expect(message(app)).toBeVisible()
  })
  test('broken settings leave the chat and the Bots in place', async ({ app }) => {
    await app.route('**/api/devices', route => route.fulfill({ json: { devices: [{ id: 'x', name: 'Broken', lastSeenAt: 'x' }] } }))
    await app.goto('/settings')
    await settings(app).getByRole('navigation', { name: 'Settings' }).getByRole('button', { name: 'Account' }).click()
    await expect(app.getByRole('alert')).toContainText('Something went wrong')
    await expect(bots(app)).toBeVisible()
  })
})
