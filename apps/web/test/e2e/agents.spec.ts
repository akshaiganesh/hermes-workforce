import { existsSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { PracticeTeam } from '../practice.ts'
import { connected, expect, pair, test as base } from './fixtures.ts'
import { Stack } from './stack.ts'

/** Making and managing agents in Chrome, with the real backend and a throwaway Hermes that really has the agents afterwards. */
const test = base.extend<object, { stack: Stack }>({ stack: [async ({}, use) => { const stack = await Stack.start({ team: new PracticeTeam() }); await use(stack); await stack.stop() }, { scope: 'worker', timeout: 90_000 }] })
test.describe.configure({ mode: 'serial' }); test.setTimeout(150_000)
const healthy = async (page: Page) => { await page.goto('/home'); await expect(page.getByText('Workforce protected')).toBeVisible({ timeout: 40_000 }) }
test.beforeEach(async ({ app }) => { await healthy(app) })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }), main = (page: Page) => page.getByRole('main'), title = (page: Page) => page.getByRole('heading', { level: 1 })
const bots = (page: Page) => page.getByRole('navigation', { name: 'Bots' }), bot = (page: Page, name = 'Price Analyst') => bots(page).getByRole('link', { name, exact: true })
const folder = (stack: Stack, agent = 'price-analyst') => join(stack.hermes.hermesHome, 'profiles', agent), agents = (page: Page) => main(page).getByRole('list', { name: 'Agents' })
const making = (page: Page) => page.getByRole('dialog', { name: 'Create new Bot' }), profile = (page: Page) => page.getByRole('dialog', { name: 'Profile' }), area = (page: Page, name: string) => main(page).getByRole('region', { name, exact: true })
const details = (page: Page) => page.getByRole('complementary', { name: 'Conversation details' }), setup = async (page: Page, tab: 'Settings' | 'Knowledge', agent = 'price-analyst') => { await page.goto(`/agents/${agent}/edit`); await page.getByRole('tab', { name: tab }).click() }
const more = (page: Page) => page.getByRole('button', { name: /^Model, skills and limits/ }).click()
/** Presses the words and types others. */
async function rewrite(where: Locator, label: string, words: string) { await where.getByRole('button', { name: new RegExp(`^${label}:`) }).click(); const field = where.getByRole('textbox', { name: label }); await field.fill(words); await field.press('Enter') }
async function choose(page: Page, what: string, value: string) { await page.getByRole('button', { name: new RegExp(`^${what}, `) }).click(); await page.getByRole('menuitemradio', { name: value, exact: true }).click(); await expect(page.getByRole('button', { name: `${what}, ${value}` })).toBeVisible() }

test('New Bot is on every page; it asks for a name and a face, makes an agent that Hermes has, and opens its chat', async ({ app, stack }) => {
  for (const path of ['/home', '/chats', '/security']) { await app.goto(path); await expect(button(app, 'New Bot')).toBeVisible() }
  await button(app, 'New Bot').click(); await expect(making(app).getByLabel('Name')).toBeFocused(); await expect(making(app).getByRole('button', { name: 'Create' })).toBeDisabled(); await making(app).getByRole('button', { name: 'Star' }).click(); await making(app).getByRole('button', { name: 'Orange' }).click()
  await making(app).getByLabel('Name').fill('Price Analyst'); await making(app).getByRole('button', { name: 'Create' }).dblclick(); await expect(title(app)).toHaveText('Price Analyst', { timeout: 30_000 }); await expect(making(app)).toHaveCount(0); await expect(app).toHaveURL(/\/chats\/price-analyst$/); await expect(bot(app)).toHaveAttribute('aria-current', 'page'); expect(await bot(app).locator('svg').first().evaluate(s => (s as SVGElement).style.color)).toContain('orange')
  const box = app.getByRole('textbox', { name: 'Message Price Analyst' }); await expect(box).toBeFocused(); await box.fill('Hello'); await box.press('Enter'); await expect(app.getByRole('list', { name: 'Messages' })).toContainText('scripted practice answer', { timeout: 30_000 })
  expect(readFileSync(join(folder(stack), 'SOUL.md'), 'utf8')).toContain('You are Price Analyst.'); expect(readFileSync(join(folder(stack), 'config.yaml'), 'utf8')).toMatch(/max_turns: 20/); expect(await stack.hermes.cli('profile', 'list')).toContain('price-analyst')
  await app.goto('/agents'); await expect(agents(app).getByRole('link', { name: 'Price Analyst' })).toHaveCount(1); await app.goto('/activity?type=agents'); await expect(main(app)).toContainText('Created the agent Price Analyst')
})
test('its description and profile are written afterwards, and Hermes gets them', async ({ app, stack }) => {
  await app.goto('/chats/price-analyst'); await button(app, 'View conversation details').click(); await expect(details(app)).toContainText('Add a description'); await rewrite(details(app), 'Description', 'Compares prices of services'); await expect(details(app).getByRole('button', { name: 'Description: Compares prices of services' })).toBeFocused()
  await details(app).getByRole('button', { name: /^Name:/ }).click(); await app.keyboard.type('Nobody'); await app.keyboard.press('Escape'); await expect(details(app).getByRole('button', { name: 'Name: Price Analyst' })).toBeFocused(); await details(app).getByRole('button', { name: 'Manage' }).click(); await expect(app).toHaveURL(/\/agents\/price-analyst\/edit$/); await expect(title(app)).toHaveText('Price Analyst')
  await app.getByRole('tab', { name: 'Knowledge' }).click(); await expect(area(app, 'Skills')).toContainText('Keep notes of its own'); await expect(area(app, 'Rules')).toContainText('Terminal and commands'); await area(app, 'Profile').getByRole('button').click(); await expect(profile(app).getByRole('button', { name: 'Save' })).toBeDisabled(); await profile(app).getByRole('textbox').fill('You compare prices.\nSay when a price is missing.'); await profile(app).getByRole('button', { name: 'Save' }).click(); await expect(profile(app)).toHaveCount(0); await expect(area(app, 'Profile')).toContainText('You compare prices. Say when a price is missing.')
  expect(readFileSync(join(folder(stack), 'SOUL.md'), 'utf8')).toContain('Say when a price is missing.'); await button(app, 'Back to chat').click(); await expect(app).toHaveURL(/\/chats\/price-analyst\//); await app.goto('/agents/price-analyst'); await expect(main(app)).toContainText('Compares prices of services'); await expect(main(app)).toContainText('A specialist you made')
})
test('it does a task, and its result is shown', async ({ app }) => {
  await app.goto('/tasks/new'); await app.getByLabel('Title').fill('Compare three offers'); await app.getByLabel('Instructions').fill('Which one is the cheapest?'); await app.getByLabel('Specialist').selectOption('price-analyst'); await button(app, 'Create and start').click()
  await expect(app.getByRole('list', { name: 'Findings' })).toContainText('Practice finding', { timeout: 90_000 })
})
test('changing it: only what is allowed, kept after a reload, and never over a change from another device', async ({ app, stack }) => {
  await app.goto('/agents/price-analyst'); await app.getByRole('link', { name: 'Edit' }).click(); await expect(title(app)).toHaveText('Price Analyst'); await more(app); await expect(button(app, 'Model, fake-model')).toBeVisible()
  // Slow saving: a second change is made while the first is still on its way.
  await app.route('**/api/agents/price-analyst', async route => { if (route.request().method() === 'PATCH') await new Promise(r => setTimeout(r, 800)); await route.continue() })
  await app.getByRole('switch', { name: 'Plan with a to-do list' }).click(); await expect(app.getByRole('switch', { name: 'Plan with a to-do list' })).not.toBeChecked(); await choose(app, 'Most steps in one task', '15'); await app.getByRole('tab', { name: 'Knowledge' }).click(); await expect(area(app, 'Skills')).not.toContainText('to-do list'); await button(app, 'Add a skill').click(); await app.getByRole('menuitem', { name: 'Search and read websites' }).click(); await expect(area(app, 'Skills')).toContainText('Search and read websites'); await button(app, 'Manage skills').click(); await expect(app.getByRole('switch', { name: 'Search and read websites' })).toBeChecked(); await expect(area(app, 'Skills')).toBeVisible(); await app.unrouteAll({ behavior: 'wait' })
  await app.reload(); await more(app); await expect(app.getByRole('switch', { name: 'Plan with a to-do list' })).not.toBeChecked(); await expect(button(app, 'Most steps in one task, 15')).toBeVisible(); const config = readFileSync(join(folder(stack), 'config.yaml'), 'utf8'); expect(config).toContain('backend: workforce-guard'); expect(config).toMatch(/max_turns: 15/)
  await app.getByRole('tab', { name: 'Knowledge' }).click(); await area(app, 'Profile').getByRole('button').click(); await profile(app).getByRole('textbox').fill('My own words'); const other = await stack.otherDevice('Phone'), { digest } = await other('GET', '/api/agents/price-analyst/setup'); expect(await other('PATCH', '/api/agents/price-analyst', { digest, role: 'From the phone', instructions: 'Words from the phone' })).toMatchObject({ role: 'From the phone' })
  await expect(profile(app)).toContainText('The profile was changed somewhere else'); await expect(profile(app).getByRole('textbox')).toHaveValue('My own words'); await expect(profile(app).getByRole('button', { name: 'Save' })).toBeDisabled(); await profile(app).getByRole('button', { name: 'Show the new version' }).click(); await expect(profile(app).getByRole('textbox')).toHaveValue('Words from the phone')
})
test('switched off and on: while it is off it gets no work and no messages, and its chat leads to the switch', async ({ app }) => {
  await app.goto('/agents/price-analyst'); await button(app, 'Switch off').click(); await app.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click(); await expect(button(app, 'Switch off')).toBeVisible(); await button(app, 'Switch off').click(); await app.getByRole('dialog').getByRole('button', { name: 'Switch off' }).click()
  await expect(button(app, 'Switch on')).toBeVisible(); await expect(main(app)).toContainText('You switched it off'); await expect(button(app, 'New chat')).toHaveCount(0); await app.goto('/tasks/new'); await expect(app.getByLabel('Specialist').locator('option', { hasText: 'Price Analyst' })).toHaveCount(0); await app.goto('/chats?agent=price-analyst'); await expect(button(app, 'New chat')).toBeDisabled()
  await app.goto('/chats/price-analyst'); await expect(main(app)).toContainText('This Bot is switched off'); await expect(app.getByRole('textbox')).toHaveCount(0); await bot(app).click({ button: 'right' }); await expect(app.getByRole('menuitem', { name: 'New chat' })).toBeDisabled(); await app.keyboard.press('Escape')
  await button(app, 'Switch it on').click(); await expect(app.getByRole('textbox', { name: 'Message Price Analyst' })).toBeVisible(); await app.goto('/agents/price-analyst'); await expect(button(app, 'Switch off')).toBeVisible(); await expect(button(app, 'New chat')).toBeVisible()
})
test.describe('restarts', () => {
  test.use({ allowProblems: true }) // the browser says that its connection was lost
  test('it is still there after the app and Hermes restart', async ({ app, stack }) => {
    await stack.stopApi(); await stack.hermes.stopGateway(); await stack.hermes.startGateway(); await stack.startApi(); await connected(app); await healthy(app); await expect(bot(app)).toBeVisible(); await app.goto('/agents/price-analyst'); await expect(main(app)).toContainText('From the phone'); await expect(main(app)).toContainText('Search and read websites'); await expect(button(app, 'Switch off')).toBeVisible()
  })
})
test('what cannot be changed here says why: Main Hermes keeps everything, the first three keep their permissions', async ({ app }) => {
  await app.goto('/agents/default'); await expect(main(app)).toContainText('Main Hermes is your own assistant with all its tools'); await expect(main(app)).toContainText('terminal'); for (const name of ['Switch off', 'Delete']) await expect(button(app, name)).toHaveCount(0); await expect(app.getByRole('link', { name: 'Edit' })).toHaveCount(0)
  await setup(app, 'Knowledge', 'default'); await expect(area(app, 'Profile')).toContainText('Change it in Hermes, not here'); await expect(area(app, 'Profile').getByRole('button')).toHaveCount(0); await expect(main(app).getByRole('button', { name: /^Name:/ })).toHaveCount(0); await app.getByRole('tab', { name: 'Settings' }).click(); await expect(area(app, 'Voice chat')).toBeVisible(); await expect(area(app, 'Advanced')).toHaveCount(0)
  await setup(app, 'Settings', 'scout'); await more(app); await expect(area(app, 'Skills')).toContainText('Fixed for the first three specialists'); await expect(app.getByRole('switch', { name: 'Search and read websites' })).toHaveCount(0); await expect(app.getByRole('switch', { name: 'Switched on' })).toBeChecked(); await expect(button(app, 'Delete')).toHaveCount(0)
  await app.goto('/chats/scout'); await button(app, 'View conversation details').click(); await expect(details(app).getByRole('button', { name: /^Name:/ })).toBeVisible(); await expect(details(app).getByRole('button', { name: /^Description/ })).toHaveCount(0)
})
test('the page of a Bot switches it off and on', async ({ app }) => {
  await setup(app, 'Settings'); await more(app); const on = app.getByRole('switch', { name: 'Switched on' }); await on.click(); await app.getByRole('dialog').getByRole('button', { name: 'Switch off' }).click(); await expect(on).not.toBeChecked(); await expect(main(app)).toContainText('Private to you, switched off'); await on.click(); await expect(on).toBeChecked()
})
test('on a phone and with the keyboard alone', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 844 }); for (const path of ['/agents/price-analyst', '/agents/price-analyst/edit']) { await app.goto(path); await expect(title(app)).not.toHaveText(''); await app.waitForLoadState('networkidle'); expect(await app.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0) }
  await more(app); await expect(button(app, 'Delete')).toBeVisible(); expect(await main(app).evaluate(m => m.firstElementChild!.scrollWidth - m.firstElementChild!.clientWidth)).toBeLessThanOrEqual(0)
  await app.goto('/agents/new'); await expect(making(app).getByLabel('Name')).toBeFocused(); await app.keyboard.type('Key Agent'); await expect(making(app).getByRole('button', { name: 'Create' })).toBeEnabled(); await app.keyboard.press('Tab'); await expect(making(app).getByRole('button', { name: 'Blob' })).toBeFocused(); await app.keyboard.press('Escape'); await expect(making(app)).toHaveCount(0)
})
test.describe('failures', () => {
  test.use({ allowProblems: true })
  test('a change that Hermes refuses says why, and the old value is shown again', async ({ app }) => {
    await setup(app, 'Settings'); await more(app); await app.getByRole('switch', { name: 'Search and read websites' }).click(); await expect(app.getByRole('switch', { name: 'Search and read websites' })).not.toBeChecked(); await button(app, 'What it hands in, Findings').click(); await app.getByRole('menuitemradio', { name: 'Leads' }).click(); await expect(main(app)).toContainText('Leads must be proved by a page'); await expect(button(app, 'What it hands in, Findings')).toBeVisible()
  })
  test('a name that is taken, and a guard that is missing: the reason is shown and nothing typed is lost', async ({ app, stack }) => {
    const name = making(app).getByLabel('Name'), create = making(app).getByRole('button', { name: 'Create' }); await app.goto('/agents/new'); await name.fill('Price Analyst'); await create.click(); await expect(making(app).getByRole('alert')).toContainText('There is already an agent called "Price Analyst"'); await expect(name).toHaveValue('Price Analyst')
    const guard = join(stack.hermes.hermesHome, 'plugins/workforce-guard'); renameSync(guard, guard + '-away'); try { await name.fill('Another one'); await expect(making(app).getByRole('alert')).toContainText('No Bot can be created right now', { timeout: 30_000 }); await expect(create).toBeDisabled(); await expect(name).toHaveValue('Another one') } finally { renameSync(guard + '-away', guard) }
    await stack.hermes.stopGateway(); await stack.hermes.startGateway(); await healthy(app)
  })
})
test('deleting asks first, keeps a copy, and the agent is gone for good', async ({ app, stack, browser }) => {
  await app.goto('/agents/price-analyst'); await button(app, 'Delete').click(); await expect(app.getByRole('dialog')).toContainText('A copy stays on this computer'); await app.keyboard.press('Escape'); await expect(title(app)).toHaveText('Price Analyst'); await button(app, 'Delete').click(); await app.getByRole('dialog').getByRole('button', { name: 'Delete agent' }).click()
  await expect(title(app)).toHaveText('Agents', { timeout: 30_000 }); await expect(agents(app).getByRole('link', { name: 'Price Analyst' })).toHaveCount(0); await expect(agents(app).getByRole('link', { name: 'scout' })).toHaveCount(1); expect(existsSync(folder(stack))).toBe(false); await app.reload(); await expect(agents(app)).not.toContainText('Price Analyst'); await expect(bot(app, 'scout')).toBeVisible(); await expect(bot(app)).toHaveCount(0)
  const page = await (await browser.newContext()).newPage(); await pair(page, stack, 'Second'); await page.goto(`${stack.url}/agents/price-analyst`); await expect(title(page)).toHaveText('Agent not found'); await page.goto(`${stack.url}/chats/price-analyst`); await expect(main(page)).toContainText('Hermes has no agent with this name'); await expect(page.getByRole('textbox')).toHaveCount(0); await page.context().close()
})
