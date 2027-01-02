import { test as base, expect, type Page } from '@playwright/test'
import type { ConversationState, MessagePage } from '@workforce/protocol'
import type { LiveConnection } from '../../src/live/connection.ts'
import type { OpenConversation } from '../../src/live/conversation.ts'
import { enter } from './fixtures.ts'
import { Stack } from './stack.ts'

/** The live link itself, in Chrome, against the real backend and a throwaway Hermes. The development server is used because
 *  it can load the two files on their own; chat pages use the same code. */
const test = base.extend<object, { stack: Stack }>({
  stack: [async ({}, use) => { const stack = await Stack.start({ mode: 'dev' }); await use(stack); await stack.stop() }, { scope: 'worker', timeout: 90_000 }],
})
interface InPage { live: LiveConnection; open: OpenConversation; drawn: string[]; reloads: number }
const WORDS = 150 // long enough that a backend on a busy computer is back before the answer ends
const whole = Array.from({ length: WORDS }, (_, i) => `word${i} `).join('')

/** Opens a new conversation with the app's own code and notes down every text that would be drawn. */
async function begin(page: Page): Promise<string> {
  const id = await page.evaluate(async () => {
    const from = (path: string) => import(/* @vite-ignore */ path)
    const { LiveConnection } = await from('/src/live/connection.ts'), { OpenConversation } = await from('/src/live/conversation.ts')
    const created = await fetch('/api/agents/default/conversations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: crypto.randomUUID() }) })
    const { id } = await created.json() as ConversationState
    const live: LiveConnection = new LiveConnection({ open: () => new WebSocket('/api/events'), onReady() {} })
    const mine: InPage = (window as any).mine = { live, drawn: [], reloads: 0, open: new OpenConversation(live, 'default', id, { reloadMessages: () => { mine.reloads++ } }) }
    mine.open.subscribe(() => { const { state } = mine.open.getSnapshot(); if (state?.live) mine.drawn.push(state.live.text) })
    live.start()
    return id
  })
  await expect.poll(() => state(page)).toMatchObject({ id, running: false })
  await page.evaluate(async ({ id, WORDS }) => {
    await fetch(`/api/agents/default/conversations/${id}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: crypto.randomUUID(), text: `[[slow ${WORDS}]]` }) })
  }, { id, WORDS })
  return id
}
const state = (page: Page) => page.evaluate(() => (window as any as { mine: InPage }).mine.open.getSnapshot().state)
const drawn = (page: Page) => page.evaluate(() => (window as any as { mine: InPage }).mine.drawn)
const reached = (page: Page, word: number) => expect.poll(async () => (await drawn(page)).at(-1), { intervals: [50], timeout: 20_000 }).toContain(`word${word} `)

async function endsWhole(page: Page, id: string) {
  await expect.poll(async () => (await state(page))!.running, { timeout: 40_000 }).toBe(false)
  const texts = await drawn(page)
  // Every text ever drawn is the exact beginning of the answer: a lost or doubled piece would break that.
  expect(texts.filter(t => !whole.startsWith(t.trimEnd()))).toEqual([])
  const history = await page.evaluate(async id => (await fetch(`/api/agents/default/conversations/${id}/messages`)).json(), id) as MessagePage
  expect(history.messages.filter(m => m.role === 'agent').map(m => m.text.trim())).toEqual([whole.trim()])
}

test.beforeEach(async ({ page, stack }) => { await enter(page, stack) })

test('the backend restarts in the middle of an answer: nothing is lost or doubled', async ({ page, stack }) => {
  const id = await begin(page)
  await reached(page, 5)
  await stack.stopApi()
  await expect.poll(() => page.evaluate(() => (window as any as { mine: InPage }).mine.live.state.link)).toBe('waiting')
  const before = (await drawn(page)).at(-1)!
  await stack.startApi()
  await expect.poll(async () => (await drawn(page)).at(-1)!.length).toBeGreaterThan(before.length)
  expect((await state(page))!.running).toBe(true) // it did come back during the answer
  await endsWhole(page, id)
})

test('the device slept in the middle of an answer: the link is replaced and nothing is lost or doubled', async ({ page }) => {
  const id = await begin(page)
  await reached(page, 5)
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 3_600_000; (window as any as { mine: InPage }).mine.live.wake() })
  await reached(page, 15)
  expect((await state(page))!.running).toBe(true)
  await endsWhole(page, id)
})
