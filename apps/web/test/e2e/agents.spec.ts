import { existsSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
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
async function fill(page: Page, name = 'Price Analyst') { await page.getByLabel('Name', { exact: true }).fill(name); await page.getByLabel('Role').fill('Compares prices of services'); await page.getByLabel('Instructions').fill('You compare prices.\nSay when a price is missing.') }

test('the New Bot link is on every page; the form explains itself, makes an agent that Hermes has, and opens its chat', async ({ app, stack }) => {
  for (const path of ['/', '/home', '/chats', '/security']) { await app.goto(path); await expect(app.getByRole('link', { name: 'New Bot' })).toBeVisible() }
  await app.getByRole('link', { name: 'New Bot' }).click(); await expect(title(app)).toHaveText('New Bot'); await expect(button(app, 'Create Bot')).toBeDisabled(); await expect(main(app)).toContainText('It can never get: Terminal and commands'); await expect(app.getByLabel('Model')).toContainText('The same as Main Hermes (fake-model)')
  await fill(app); await app.getByLabel(/^Leads/).check(); await expect(main(app)).toContainText('Leads need proof from a page'); await expect(button(app, 'Create Bot')).toBeDisabled(); await app.getByLabel(/^Findings/).check(); await app.getByLabel('Most steps in one task').fill('99'); await expect(button(app, 'Create Bot')).toBeDisabled(); await app.getByLabel('Most steps in one task').fill('15')
  await button(app, 'Create Bot').dblclick(); await expect(title(app)).toHaveText('Price Analyst', { timeout: 30_000 }); await expect(app).toHaveURL(/\/chats\/price-analyst$/); await expect(main(app)).toContainText('Compares prices of services'); await expect(bot(app)).toHaveAttribute('aria-current', 'page')
  const box = app.getByRole('textbox', { name: 'Message Price Analyst' }); await expect(box).toBeFocused(); await box.fill('Hello'); await box.press('Enter'); await expect(app.getByRole('list', { name: 'Messages' })).toContainText('scripted practice answer', { timeout: 30_000 })
  await app.goto('/agents/price-analyst'); await expect(main(app)).toContainText('A specialist you made'); await expect(main(app)).toContainText('Keep notes of its own'); await expect(main(app)).toContainText('Terminal and commands')
  expect(readFileSync(join(folder(stack), 'SOUL.md'), 'utf8')).toContain('Say when a price is missing.'); expect(readFileSync(join(folder(stack), 'config.yaml'), 'utf8')).toMatch(/max_turns: 15/); expect(await stack.hermes.cli('profile', 'list')).toContain('price-analyst')
  await app.goto('/agents'); await expect(agents(app).getByRole('link', { name: 'Price Analyst' })).toHaveCount(1); await app.goto('/activity?type=agents'); await expect(main(app)).toContainText('Created the agent Price Analyst')
})
test('it does a task, and its result is shown', async ({ app }) => {
  await app.goto('/tasks/new'); await app.getByLabel('Title').fill('Compare three offers'); await app.getByLabel('Instructions').fill('Which one is the cheapest?'); await app.getByLabel('Specialist').selectOption('price-analyst'); await button(app, 'Create and start').click()
  await expect(app.getByRole('list', { name: 'Findings' })).toContainText('Practice finding', { timeout: 90_000 })
})
test('changing it: only what is allowed, kept after a reload, and never over a change from another device', async ({ app, stack }) => {
  await bot(app).click(); await button(app, 'View conversation details').click(); await app.getByRole('complementary', { name: 'Conversation details' }).getByRole('button', { name: 'Manage' }).click(); await expect(title(app)).toHaveText('Edit Price Analyst')
  await app.goto('/agents/price-analyst'); await app.getByRole('link', { name: 'Edit' }).click(); await expect(title(app)).toHaveText('Edit Price Analyst'); await expect(app.getByLabel('Instructions')).toHaveValue('You compare prices.\nSay when a price is missing.')
  await app.getByLabel('Role').fill('Compares offers'); await app.getByLabel(/^Plan with a to-do list/).uncheck(); await app.getByLabel(/^Search and read websites/).check(); await button(app, 'Save changes').click(); await expect(title(app)).toHaveText('Price Analyst'); await expect(app).toHaveURL(/\/chats\/price-analyst$/); await app.goto('/agents/price-analyst'); await expect(main(app)).toContainText('Compares offers'); await expect(main(app)).toContainText('Search and read websites')
  expect(readFileSync(join(folder(stack), 'config.yaml'), 'utf8')).toContain('backend: workforce-guard')
  await app.goto('/agents/price-analyst/edit'); await app.getByLabel('Role').fill('My own words'); const other = await stack.otherDevice('Phone'), { digest } = await other('GET', '/api/agents/price-analyst/setup'); expect(await other('PATCH', '/api/agents/price-analyst', { digest, role: 'From the phone' })).toMatchObject({ role: 'From the phone' })
  await expect(main(app)).toContainText('This agent was changed somewhere else'); await expect(app.getByLabel('Role')).toHaveValue('My own words'); await button(app, 'Show the new version').click(); await expect(app.getByLabel('Role')).toHaveValue('From the phone')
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
  await app.goto('/agents/scout'); await expect(button(app, 'Switch off')).toBeVisible(); await expect(button(app, 'Delete')).toHaveCount(0); await app.getByRole('link', { name: 'Edit' }).click(); await expect(main(app)).toContainText('Its permissions are fixed'); await expect(app.getByLabel(/^Search and read websites/)).toHaveCount(0); await expect(app.getByLabel('Role')).toBeDisabled()
})
test('the form on a phone and with the keyboard alone', async ({ app }) => {
  await app.setViewportSize({ width: 390, height: 844 }); for (const path of ['/agents/new', '/agents/price-analyst', '/agents/price-analyst/edit']) { await app.goto(path); await expect(title(app)).not.toHaveText(''); await app.waitForLoadState('networkidle'); expect(await app.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0) }
  await app.goto('/agents/new'); await app.getByLabel('Name', { exact: true }).focus(); await app.keyboard.type('Key Agent'); await app.keyboard.press('Tab'); await app.keyboard.type('Typed'); await app.keyboard.press('Tab'); await app.keyboard.type('By keyboard'); await expect(button(app, 'Create Bot')).toBeEnabled()
})
test.describe('failures', () => {
  test.use({ allowProblems: true })
  test('a name that is taken, and a guard that is missing: the reason is shown and nothing typed is lost', async ({ app, stack }) => {
    await app.goto('/agents/new'); await fill(app); await button(app, 'Create Bot').click(); await expect(app.getByRole('alert')).toContainText('There is already an agent called "Price Analyst"'); await expect(app.getByLabel('Role')).toHaveValue('Compares prices of services')
    const guard = join(stack.hermes.hermesHome, 'plugins/workforce-guard'); renameSync(guard, guard + '-away'); try { await expect(main(app)).toContainText('No agent can be created right now', { timeout: 30_000 }); await expect(button(app, 'Create Bot')).toBeDisabled(); await expect(app.getByLabel('Role')).toHaveValue('Compares prices of services') } finally { renameSync(guard + '-away', guard) }
    await stack.hermes.stopGateway(); await stack.hermes.startGateway(); await healthy(app)
  })
})
test('deleting asks first, keeps a copy, and the agent is gone for good', async ({ app, stack, browser }) => {
  await app.goto('/agents/price-analyst'); await button(app, 'Delete').click(); await expect(app.getByRole('dialog')).toContainText('A copy stays on this computer'); await app.keyboard.press('Escape'); await expect(title(app)).toHaveText('Price Analyst'); await button(app, 'Delete').click(); await app.getByRole('dialog').getByRole('button', { name: 'Delete agent' }).click()
  await expect(title(app)).toHaveText('Agents', { timeout: 30_000 }); await expect(agents(app).getByRole('link', { name: 'Price Analyst' })).toHaveCount(0); await expect(agents(app).getByRole('link', { name: 'scout' })).toHaveCount(1); expect(existsSync(folder(stack))).toBe(false); await app.reload(); await expect(agents(app)).not.toContainText('Price Analyst'); await expect(bot(app, 'scout')).toBeVisible(); await expect(bot(app)).toHaveCount(0)
  const page = await (await browser.newContext()).newPage(); await pair(page, stack, 'Second'); await page.goto(`${stack.url}/agents/price-analyst`); await expect(title(page)).toHaveText('Agent not found'); await page.goto(`${stack.url}/chats/price-analyst`); await expect(main(page)).toContainText('Hermes has no agent with this name'); await expect(page.getByRole('textbox')).toHaveCount(0); await page.context().close()
})
