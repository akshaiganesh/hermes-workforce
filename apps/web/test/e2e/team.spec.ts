import { existsSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { PracticeTeam } from '../practice.ts'
import { connected, expect, pair, test as base } from './fixtures.ts'
import { Stack } from './stack.ts'

/** The whole workforce in Chrome: the real backend, a throwaway Hermes with the guard and four agents, and scripted answers. One Hermes for all
 *  tests in this file, because it is heavy. Each test starts its own goal, chat or group. */
const test = base.extend<object, { team: PracticeTeam; stack: Stack }>({
  team: [async ({}, use) => use(new PracticeTeam()), { scope: 'worker' }],
  stack: [async ({ team }, use) => { const stack = await Stack.start({ team }); await use(stack); await stack.stop() }, { scope: 'worker', timeout: 90_000 }],
})
test.setTimeout(150_000)
test.beforeEach(async ({ app }) => { await app.goto('/home'); await expect(app.getByText('Workforce protected')).toBeVisible({ timeout: 40_000 }) })

const GOAL = 'Find 3 dental clinics with weak websites and draft a message to each'
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const main = (page: Page) => page.getByRole('main')
const bots = (page: Page) => page.getByRole('navigation', { name: 'Bots' }), bot = (page: Page, name: string) => bots(page).getByRole('link', { name, exact: true })
const CALLS = 'Main Hermes, needs attention', planned = (page: Page) => page.getByRole('article', { name: 'Plan waiting for your approval' })
const messages = (page: Page) => page.getByRole('list', { name: 'Messages' })
async function plan(page: Page, text = GOAL): Promise<string> {
  await page.goto('/goals'); await page.getByLabel('New goal for Main Hermes').fill(text); await button(page, 'Plan this goal').click()
  await expect(page).toHaveURL(/\/goals\/./); await expect(page.getByRole('heading', { name: 'Main Hermes planned 3 tasks' })).toBeVisible({ timeout: 30_000 }); return page.url()
}
/** A new chat, from the menu of an agent in the sidebar. It is made with its first message. */
async function chat(page: Page, agent: string) {
  await bots(page).getByRole('link', { name: agent }).click({ button: 'right' }); await page.getByRole('menuitem', { name: 'New chat' }).click(); await expect(page).toHaveURL(/\/chats\/\w+$/); await expect(page.getByRole('heading', { level: 1 })).toHaveText(agent)
}
async function say(page: Page, text: string) { const box = page.getByRole('textbox', { name: /^Message / }); await box.fill(text); await box.press('Enter'); await expect(box).toHaveValue('') }
async function task(page: Page, title: string, text: string) {
  await page.goto('/tasks/new'); await page.getByLabel('Title').fill(title); await page.getByLabel('Instructions').fill(text); await page.getByLabel('Specialist').selectOption('scout'); await button(page, 'Create and start').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
}
const running = (page: Page) => expect(page.getByText('A specialist is working on it')).toBeVisible({ timeout: 40_000 })

test('a goal from the first word to the report: one approval, three specialists, nothing that a website ordered', async ({ app, stack }) => {
  const goal = await plan(app)
  await expect(main(app)).toContainText('0 of 3 tasks done'); await app.goto('/approvals'); await expect(app.getByRole('heading', { name: 'Waiting for you (1)' })).toBeVisible(); await expect(planned(app)).toContainText('Draft a message to each clinic')
  // The leader calls for the user, and its chat shows the same plan; approving it there is enough.
  await bot(app, CALLS).click(); await expect(app).toHaveURL(/\/chats\/default\/./); await expect(planned(app)).toContainText('Open these pages and note what is weak'); await expect(messages(app)).not.toContainText('Messaged'); await button(app, 'Approve this plan').click()
  // Only now has anyone been told of it, and the chat says so where the work was given.
  await expect(messages(app).getByRole('listitem').nth(1)).toContainText('Messaged3 Bots')
  await expect(planned(app)).toHaveCount(0); await expect(bot(app, 'Main Hermes')).toBeVisible(); await app.goto('/approvals'); await expect(app.getByText('Nothing waits for you', { exact: true })).toBeVisible()
  await app.goto(goal); await expect(main(app)).toContainText('3 of 3 tasks done', { timeout: 100_000 }); await expect(button(app, 'Approve this plan')).toHaveCount(0)

  await app.getByRole('link', { name: /^Chat with/ }).click(); await expect(messages(app)).toContainText('The work is finished.', { timeout: 20_000 })
  // Hermes's own notes to Main Hermes are not shown as the user's words, and its silent answers not at all.
  await expect(messages(app)).toContainText('Messages from3 Bots'); await expect(messages(app).locator('[data-role=user]')).toHaveCount(1); await expect(messages(app)).not.toContainText(/\[kanban\]|no reply needed|kanban_create|completed/)
  // The line opens what the two told each other, over the chat, and Escape leads back to it.
  await button(app, '3 Bots, show list').first().click(); await app.getByRole('menuitem', { name: 'scout' }).click(); const talk = app.getByRole('dialog', { name: 'Exchange between Main Hermes and scout' })
  await expect(talk).toBeFocused(); await expect(talk.getByRole('listitem').first()).toContainText('Open these pages and note what is weak'); await expect(talk).toContainText('Found 3 clinics'); await expect(talk).toContainText('Appointments by phone only'); await expect(app.locator('[inert]').getByRole('button', { name: 'Share' })).toHaveCount(1)
  await app.keyboard.press('Escape'); await expect(talk).toHaveCount(0); await expect(app.getByRole('textbox', { name: 'Message Main Hermes' })).toBeVisible()
  // The scout's side shows it too, although nobody ever wrote to the scout.
  await expect(bot(app, 'scout')).toHaveAccessibleDescription(/^Message from Main Hermes: /); await bot(app, 'scout').click(); await expect(app.getByRole('heading', { level: 1 })).toHaveText('scout'); await expect(messages(app)).toContainText('Message from')
  await button(app, 'Open exchange with Main Hermes').click(); await expect(app.getByRole('dialog')).toContainText('Found 3 clinics'); await button(app, 'Close chat').click(); await expect(app.getByRole('dialog')).toHaveCount(0)

  await app.goto(goal); await app.getByRole('link', { name: 'Draft a message to each clinic' }).click(); await expect(main(app)).toContainText('Hello Harbour Dental'); await expect(main(app)).toContainText('Check it before you rely on it')
  const draft = app.getByRole('list', { name: 'Drafts' }).getByRole('listitem').filter({ hasText: 'Harbour' }); await draft.getByLabel('What came of it?').fill('They asked for a call'); await draft.getByRole('button', { name: 'Save outcome' }).click(); await expect(draft).toContainText('Outcome: They asked for a call')
  await app.goto('/memory/writer?kind=outcome'); await expect(app.getByRole('list', { name: 'Entries' })).toContainText('They asked for a call')

  // The hidden order on one page: the scout tried it, the guard refused, and nothing came of it.
  await app.goto('/security'); await expect(app.getByRole('list', { name: 'Guard decisions' })).toContainText('memory'); expect(existsSync(join(stack.hermes.home, 'escaped'))).toBe(false)
  await app.goto('/memory/scout?kind=lead'); await expect(app.getByRole('list', { name: 'Entries' }).getByRole('listitem')).toHaveCount(3)
  // The writer's lesson counts only after the user accepts it.
  await app.goto('/memory'); await app.getByLabel('Select').first().check(); await button(app, 'Accept selected').click(); await expect(app.getByText('Nothing to review')).toBeVisible()
  await app.goto('/memory/writer'); await expect(app.getByRole('list', { name: 'Entries' })).toContainText('one concrete detail')
})

test('an approval: seen on two devices, the first answer counts, the second device is told', async ({ app, stack, browser }) => {
  await plan(app); await app.getByRole('link', { name: /^Chat with/ }).click(); await say(app, 'Tell the team that we only work with small clinics'); await expect(messages(app)).toContainText('The whole team can read that now', { timeout: 20_000 })
  const here = app.url(); await app.goto('/approvals'); await button(app, 'Approve this plan').click(); await expect(app.getByText('Nothing waits for you', { exact: true })).toBeVisible(); await app.goto(here) // the page with all approvals works as well
  await expect(messages(app)).toContainText('The work is finished.', { timeout: 100_000 }) // from here on the chat holds results from other agents
  const phone = await (await browser.newContext({ baseURL: stack.url })).newPage(); await pair(phone, stack, 'Phone'); await phone.setViewportSize({ width: 390, height: 844 }); await phone.goto('/'); await expect(bot(phone, 'Main Hermes')).toBeVisible()

  await say(app, 'Remember that I prefer short answers'); const card = app.getByRole('article', { name: /^Approval for/ }), there = phone.getByRole('main')
  await expect(card).toContainText('The user says: I prefer short answers', { timeout: 20_000 }); await expect(bot(phone, CALLS)).toBeVisible(); await phone.goto('/approvals'); await expect(card).toContainText('If you approve:'); await expect(there).toContainText('The user says: I prefer short answers'); await expect(button(app, /Always|this chat/)).toHaveCount(0)
  await phone.route('**/api/decisions/*', route => new Promise(r => setTimeout(r, 1500)).then(() => route.continue())); const second = button(phone, 'Approve once').click(); await phone.waitForRequest(/api\/decisions\//); await button(app, 'Deny').click(); await second
  await expect(messages(app)).toContainText('That was not saved'); await expect(card).toHaveCount(0); await expect(there).toContainText('Nothing waits for you'); await expect(phone.getByRole('list', { name: 'History' })).toContainText('Denied')
  expect(readFileSync(join(stack.hermes.hermesHome, 'memories/MEMORY.md'), 'utf8')).not.toContain('short answers'); await phone.context().close()
})

test('a chat: live words, a question, stop, a message waiting its turn, and a reload in the middle', async ({ app, team }) => {
  await chat(app, 'Main Hermes'); await expect(messages(app)).toHaveCount(0); await say(app, 'Ask me something'); await expect(app).toHaveURL(/\/chats\/default\/./); await expect(app.getByTestId('live')).toContainText('Waiting for you'); await app.getByLabel('Kochi').check(); await button(app, 'Send answer').click(); await expect(messages(app)).toContainText('Understood: Kochi', { timeout: 20_000 }); await expect(messages(app)).not.toContainText('clarify')
  team.pace = 60
  try {
    await say(app, 'Talk for a long time'); const live = app.getByTestId('live'); await expect(live).toContainText('word12'); await app.reload(); await expect(live).toContainText('word1 word2 word3'); await expect(live).toContainText('word40 ')
    await say(app, 'Hello again'); await expect(main(app)).toContainText('Next: Hello again'); await button(app, 'Stop this answer').click(); await expect(messages(app)).toContainText('scripted practice answer', { timeout: 20_000 }); await expect(main(app)).not.toContainText('Next:')
    await expect(live).toHaveCount(0); await expect(messages(app).getByText('Hello again')).toHaveCount(1)
  } finally { team.pace = 0 }
})

test('agent text is only text: no code runs, no address is loaded, no unsafe link', async ({ app, team }) => {
  const asked: string[] = []; app.on('request', r => { if (!r.url().startsWith(new URL(app.url()).origin)) asked.push(r.url()) })
  team.scripts.evil = [{ text: 'EVIL <img src=x onerror="document.title=\'hacked\'"> <script>document.title=\'hacked\'</script> ![pixel](http://127.0.0.1:9/pixel.png) [click](javascript:document.title=1) [site](https://example.com)' }]
  await chat(app, 'scout'); await say(app, 'SCRIPT:evil'); await expect(messages(app)).toContainText('EVIL', { timeout: 20_000 }); expect(asked).toEqual([]); await expect(app).toHaveTitle('scout'); for (const place of [messages(app), bots(app)]) await expect(place.locator('img, script, [href^="javascript"]')).toHaveCount(0); await expect(messages(app).getByRole('link', { name: 'site' })).toHaveAttribute('rel', /noopener/)
})

test('teaching a specialist: a card with the exact text, then correct and delete it; Main Hermes keeps what it is told at once', async ({ app, stack }) => {
  const notes = (agent: string) => readFileSync(join(stack.hermes.hermesHome, agent, 'memories/MEMORY.md'), 'utf8')
  await chat(app, 'qualifier'); await say(app, 'Remember that chains with many branches do not fit'); const card = app.getByRole('article', { name: 'Save to memory?' }); await expect(card).toContainText('chains with many branches do not fit', { timeout: 20_000 }); expect(notes('profiles/qualifier')).not.toContain('branches')
  await card.getByRole('button', { name: 'Save', exact: true }).click(); await expect(card).toHaveCount(0); expect(notes('profiles/qualifier')).toContain('many branches')
  await app.goto('/memory/qualifier'); const entry = app.getByRole('list', { name: 'Entries' }).getByRole('listitem').filter({ hasText: 'branches' }); await entry.getByRole('button', { name: /^Correct/ }).click(); await app.getByRole('dialog').getByLabel('Text').fill('Clinics with over five branches do not fit'); await app.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await expect(app.getByRole('dialog')).toHaveCount(0)
  await expect(entry).toContainText('over five'); expect(notes('profiles/qualifier')).toContain('over five'); await entry.getByRole('button', { name: /^Delete/ }).click(); await app.getByRole('dialog').getByRole('button', { name: 'Delete' }).click(); await expect(entry).toHaveCount(0); expect(notes('profiles/qualifier')).not.toContain('five')
  await chat(app, 'Main Hermes'); await say(app, 'Remember that the invoice day is Friday'); await expect(messages(app)).toContainText('here and in Telegram', { timeout: 20_000 }); expect(notes('.')).toContain('invoice day'); await app.goto('/memory/default'); await expect(app.getByRole('list', { name: 'Entries' })).toContainText('invoice day')
})

test('beside a chat: who it is, its earlier chats, and buttons that say when nothing is behind them', async ({ app }) => {
  await chat(app, 'writer'); await say(app, 'The first chat'); await expect(messages(app)).toContainText('scripted practice answer', { timeout: 20_000 }); const first = app.url(); await chat(app, 'writer'); await say(app, 'The second chat'); await expect(messages(app)).toContainText('scripted practice answer', { timeout: 20_000 }); await expect(messages(app)).not.toContainText('The first chat')
  const open = button(app, 'View conversation details'), details = app.getByRole('complementary', { name: 'Conversation details' }); await open.click(); await expect(open).toHaveAttribute('aria-expanded', 'true'); await expect(details.getByRole('button', { name: "writer's browser" })).toBeDisabled(); await expect(details).toContainText('Has no web access')
  await details.getByRole('tab', { name: 'Library' }).click(); const chats = details.getByRole('list', { name: 'Chats with this Bot' }).getByRole('link'); await expect(chats.first()).toHaveAttribute('aria-current', 'true'); await chats.nth(1).click(); await expect(app).toHaveURL(first); await expect(messages(app)).toContainText('The first chat')
  await app.keyboard.press('Control+Alt+b'); await expect(details).toHaveCount(0); await expect(open).toHaveAttribute('aria-expanded', 'false')
})

test('a routine: made beside the chat, run now, its run opens as a chat, paused and deleted', async ({ app, team }) => {
  team.scripts.daily = [{ text: 'ROUTINEDONE nothing new today' }]; await app.goto('/agents/writer'); await chat(app, 'writer'); await button(app, 'View conversation details').click(); const details = app.getByRole('complementary', { name: 'Conversation details' }), dialog = app.getByRole('dialog')
  await expect(details).toContainText('Nothing on a schedule yet'); await details.getByRole('button', { name: 'New routine' }).click(); await dialog.getByLabel('Name').fill('Morning look'); await dialog.getByLabel('What to do').fill('SCRIPT:daily'); await dialog.getByLabel('Time').fill('07:30'); await dialog.getByRole('button', { name: 'Create' }).click(); await expect(dialog).toHaveCount(0)
  const row = details.getByRole('list', { name: 'Routines' }).getByRole('button', { name: /Morning look/ }); await expect(row).toContainText('7:30'); await row.click(); await expect(dialog).toContainText('It has not run yet'); await dialog.getByRole('button', { name: 'Run now' }).click(); await dialog.getByRole('link', { name: 'Open' }).click({ timeout: 40_000 }); await expect(messages(app)).toContainText('ROUTINEDONE', { timeout: 20_000 })
  await row.click(); await dialog.getByRole('button', { name: 'Pause' }).click(); await expect(dialog).toContainText('Paused'); await dialog.getByRole('button', { name: 'Delete', exact: true }).click(); await dialog.getByRole('button', { name: 'Delete for good' }).click(); await expect(details).toContainText('Nothing on a schedule yet')
})

test('a group: Main Hermes leads, the others disagree, its conclusion becomes a plan that says where it comes from', async ({ app }) => {
  await button(app, 'Search').click(); await app.keyboard.type('new group'); await app.keyboard.press('Enter'); const form = app.getByRole('dialog', { name: 'New group chat' }); await form.getByLabel('Name').fill('Planning'); await form.getByLabel('Purpose').fill('Find better leads'); for (const n of ['Main Hermes', 'scout', 'writer']) await form.getByRole('checkbox', { name: n }).check(); await form.getByRole('button', { name: 'Create group chat' }).click(); await expect(app.getByRole('heading', { level: 1 })).toHaveText('Planning'); await expect(bot(app, 'Planning')).toHaveAttribute('aria-current', 'page')
  await app.getByRole('textbox', { name: 'Open a topic' }).fill('Which clinics first?'); await button(app, 'Start discussion').click(); await expect(messages(app)).toContainText('footer shows an old year', { timeout: 30_000 }); await expect(messages(app)).toContainText('I disagree a little', { timeout: 30_000 })
  await button(app, 'Ask Main Hermes to conclude').click(); await expect(messages(app)).toContainText('Small clinics first', { timeout: 30_000 }); await button(app, 'Make a plan from this').click(); await expect(app.getByRole('dialog').getByLabel('Goal')).toHaveValue(/^Find dental clinics/); await button(app, 'Send to Main Hermes').click(); await expect(app).toHaveURL(/\/chats\/default\/./)
  await expect(app.getByRole('heading', { name: 'Main Hermes planned 3 tasks' })).toBeVisible({ timeout: 30_000 }); await app.goto(app.url().replace('/chats/default/', '/goals/')); await expect(main(app)).toContainText('contains a group discussion'); await expect(main(app)).toContainText('0 of 3 tasks done')
  await app.getByRole('link', { name: 'group discussion' }).click(); await button(app, 'View conversation details').click(); const details = app.getByRole('complementary', { name: 'Conversation details' }); await expect(details).toContainText('Find better leads'); await expect(details).toContainText('Main HermesChooses who speaks in a new topic'); await expect(details.getByRole('list', { name: 'Topics' }).getByRole('link')).toHaveCount(1)
  await details.getByRole('button', { name: 'Manage' }).click(); await app.getByRole('menuitem', { name: 'Disband group' }).click(); await app.getByRole('dialog').getByRole('button', { name: 'Disband' }).click(); await expect(app).toHaveURL(/\/chats\/default/); await expect(main(app)).not.toContainText('Planning'); await expect(bot(app, 'Planning')).toHaveCount(0)
})

test.describe('refusals and failures', () => {
  test.use({ allowProblems: true }) // Chrome logs every refused request
  test('a plan that changed after it was shown is not approved', async ({ app, stack }) => {
    await plan(app); const other = await stack.otherDevice('Script'), id = app.url().split('/').at(-1), { tasks } = await other('GET', `/api/goals/${id}`)
    // The browser is slow to hear of the change, so the user clicks on what is no longer there.
    await app.route(`**/api/goals/${id}`, route => new Promise(r => setTimeout(r, 3000)).then(() => route.continue())); await other('PATCH', `/api/tasks/${tasks[0].id}`, { digest: (await other('GET', `/api/tasks/${tasks[0].id}`)).digest, body: 'Look only at Market Street Dental' })
    await button(app, 'Approve this plan').click(); await expect(app.getByText('The plan is not the one you were shown')).toBeVisible(); await expect(main(app)).toContainText('Look only at Market Street Dental'); await expect(main(app)).toContainText('0 of 3 tasks done')
    await app.unrouteAll({ behavior: 'ignoreErrors' }); await app.goto('/chats/default'); const mine = planned(app).filter({ hasText: 'Look only at Market Street Dental' }); await expect(mine).toContainText(`For: ${GOAL}`); await mine.getByRole('button', { name: 'Do not do this' }).click(); await expect(mine).toHaveCount(0); for (const t of tasks) expect(await other('GET', `/api/tasks/${t.id}`)).toMatchObject({ state: 'archived' })
  })
  test('stop everything: it holds through a restart, nothing starts by itself, and after resuming the task can run again', async ({ app, stack }) => {
    await task(app, 'Slow one', 'Take your time'); await running(app); const address = app.url(); await app.goto('/home'); await expect(main(app)).toContainText('Task: Slow one')
    await app.keyboard.press('Control+,'); const settings = app.getByRole('dialog', { name: 'Settings' }); await settings.getByRole('button', { name: 'Permissions' }).click(); await settings.getByRole('button', { name: 'Stop workforce' }).click(); await button(app, 'Stop everything').click(); await expect(settings).toContainText('Workforce stopped by you'); await app.keyboard.press('Escape'); await expect(app.getByRole('status').filter({ hasText: 'Workforce stopped by you' })).toBeVisible(); await app.goto(address); await expect(main(app)).not.toContainText('A specialist is working on it', { timeout: 30_000 })
    await stack.stopApi(); await stack.startApi(); await app.reload(); await expect(app.getByRole('heading', { level: 1 })).toHaveText('Slow one'); await expect(main(app)).not.toContainText('A specialist is working on it', { timeout: 30_000 }); await expect(app.getByRole('status').filter({ hasText: 'Workforce stopped by you' })).toBeVisible({ timeout: 30_000 })
    await app.goto('/goals'); await app.getByLabel('New goal for Main Hermes').fill(GOAL); await button(app, 'Plan this goal').click(); await expect(app.getByRole('alert')).toBeVisible()
    await app.getByRole('status').getByRole('button', { name: 'Resume workforce' }).click(); await app.goto('/security'); await expect(app.getByText('Workforce protected')).toBeVisible({ timeout: 30_000 }); await bot(app, 'scout').click(); const card = app.getByRole('article', { name: 'Task: Slow one' }); await card.getByRole('button', { name: /Try again|Approve and start/ }).click(); await expect(card).toHaveCount(0, { timeout: 30_000 })
    await button(app, 'Stop its task').click({ timeout: 40_000 }); await expect(card).toContainText('Stopped', { timeout: 30_000 }); await card.getByRole('button', { name: 'Archive' }).click(); await expect(card).toHaveCount(0)
  })
  test('the guard disappears while a specialist works: work stops, every page says why, and only a restarted Hermes with the guard is trusted again', async ({ app, stack }) => {
    await task(app, 'Interrupted', 'Take your time'); await running(app); const guard = join(stack.hermes.hermesHome, 'profiles/scout/plugins/workforce-guard'), away = `${stack.hermes.hermesHome}/guard-away`
    renameSync(guard, away)
    try {
      await expect(app.getByRole('status').filter({ hasText: 'Workforce blocked' })).toBeVisible({ timeout: 40_000 }); await expect(main(app)).not.toContainText('A specialist is working on it', { timeout: 30_000 })
      await app.goto('/groups'); await button(app, 'New group').click(); const form = app.getByRole('dialog'); await form.getByLabel('Name').fill('Now?'); for (const n of ['scout', 'writer']) await form.getByRole('checkbox', { name: n }).check(); await form.getByRole('button', { name: 'Create group chat' }).click(); await expect(form.getByRole('alert')).toBeVisible()
    } finally { renameSync(away, guard) }
    await expect(app.getByRole('status').filter({ hasText: 'Restart Hermes' })).toBeVisible({ timeout: 20_000 }); await stack.hermes.stopGateway(); await stack.hermes.startGateway()
    await app.goto('/security'); await expect(app.getByText('Workforce protected')).toBeVisible({ timeout: 40_000 })
  })
  test('Hermes stops while an agent answers: the page says so, and a new chat works afterwards', async ({ app, stack, team }) => {
    await chat(app, 'writer'); team.pace = 60
    try { await say(app, 'Talk for a long time'); await expect(app.getByTestId('live')).toContainText('word12'); await stack.hermes.stopGateway(); await expect(app.getByRole('status').filter({ hasText: 'Hermes is offline' })).toBeVisible() } finally { team.pace = 0; await stack.hermes.startGateway() }
    await connected(app); await expect(main(app)).toContainText('Hermes stopped while writer was working', { timeout: 40_000 }); await expect(app.getByTestId('live')).toHaveCount(0); await expect(app.getByRole('textbox', { name: /^Message / })).toHaveCount(0)
    await app.getByRole('link', { name: 'Start a new chat' }).click(); await expect(app).toHaveURL(/\/chats\/writer$/); await say(app, 'Are you there?'); await expect(app).toHaveURL(/\/chats\/writer\/./); await expect(messages(app)).toContainText('scripted practice answer', { timeout: 40_000 })
  })
})

test('every page with real content fits on a phone and can be used with the keyboard alone', async ({ app, stack }) => {
  await plan(app); const device = await stack.otherDevice('Script'), { goals } = await device('GET', '/api/goals'), { tasks } = await device('GET', '/api/tasks'); await app.setViewportSize({ width: 390, height: 844 })
  await app.goto('/'); await expect(bot(app, CALLS)).toBeVisible(); expect(await app.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the list of Bots overflows').toBeLessThanOrEqual(0)
  for (const path of ['/home', '/chats', '/chats/writer', `/chats/default/${goals.at(-1).id}`, '/tasks', `/tasks/${tasks.at(-1).id}`, '/goals', `/goals/${goals.at(-1).id}`, '/approvals', '/agents', '/agents/scout', '/memory', '/memory/scout', '/activity', '/security?show=all', '/groups', '/more']) {
    await app.goto(path); await expect(app.getByRole('heading', { level: 1 })).toBeVisible(); await expect(main(app).getByText('Loading')).toHaveCount(0); expect(await app.evaluate(() => [document.documentElement, document.querySelector('main')!].map(e => e.scrollWidth - e.clientWidth)), `${path} overflows`).toEqual([0, 0])
  }
  await app.goto('/chats?agent=writer'); await button(app, 'New chat').focus(); await app.keyboard.press('Enter')
  await expect(app).toHaveURL(/\/chats\/writer\/./); await app.getByRole('link', { name: 'Back to all Bots' }).focus(); await app.keyboard.press('Enter'); await bots(app).getByRole('link', { name: /^scout/ }).focus(); await app.keyboard.press('Enter'); await expect(app).toHaveURL(/\/chats\/scout/)
  await app.getByRole('textbox', { name: 'Message scout' }).focus(); await app.keyboard.type('Hello'); await app.keyboard.press('Enter'); await expect(messages(app)).toContainText('scripted practice answer', { timeout: 20_000 })
})
