import { beforeEach, expect, test } from 'vitest'
import { ActivityLog } from '../../src/activity.ts'
import { openDatabase } from '../../src/db.ts'

let log: ActivityLog
beforeEach(() => { log = new ActivityLog(openDatabase(':memory:')) })
const add = (n: number, extra = {}) => log.add({ key: `k${n}`, at: n, kind: 'test', text: `item ${n}`, ...extra })

test('pages from newest to oldest without gaps or repeats', () => {
  for (let i = 1; i <= 5; i++) add(i)
  const first = log.page({ limit: 2 })
  expect(first.items.map(i => i.text)).toEqual(['item 5', 'item 4'])
  add(6)
  const second = log.page({ limit: 2, before: first.before! })
  expect(second.items.map(i => i.text)).toEqual(['item 3', 'item 2'])
  expect(log.page({ limit: 2, before: second.before! })).toMatchObject({ items: [{ text: 'item 1' }], before: null })
})
test('the same event is recorded once', () => {
  expect(add(1)).toMatchObject({ text: 'item 1' })
  expect(add(1)).toBeNull()
  expect(log.page({ limit: 10 }).items).toHaveLength(1)
})
test('filters by agent', () => {
  add(1, { agentId: 'a' }); add(2, { agentId: 'b' })
  expect(log.page({ limit: 10, agentId: 'a' }).items.map(i => i.text)).toEqual(['item 1'])
})
test('hides credentials and shortens long text', () => {
  const secret = 'sk-ant-api03-abcdefghijklmnop'
  const item = add(1, { text: `curl -H "Authorization: Bearer abc.def.ghijkl" --password=hunter22 ${secret} ${'x'.repeat(1000)}` })!
  expect(item.text).not.toMatch(/abc\.def|hunter22|sk-ant/)
  expect(item.text.length).toBeLessThanOrEqual(500)
})
test('forgets entries older than 90 days', () => {
  const now = 200 * 86_400_000
  log.add({ key: 'old', at: now - 91 * 86_400_000, kind: 'test', text: 'old' }); log.add({ key: 'new', at: now, kind: 'test', text: 'new' })
  log.prune(now)
  expect(log.page({ limit: 10 }).items.map(i => i.text)).toEqual(['new'])
})
