import { afterEach, beforeEach, expect, test } from 'vitest'
import { id, startApp, type TestApp } from '../support/app.ts'
import { until } from '../support/until.ts'

/** The real server with the real checks, and no Hermes at all. */
let app: TestApp
beforeEach(async () => { app = await startApp({ guarded: true }) })
afterEach(() => app.stop())

test('says why the workforce is paused', async () => {
  await until(async () => (await app.client.get('/api/security')).checkedAt)
  expect(await app.client.get('/api/security')).toMatchObject({ healthy: false, problems: [{ code: 'hermes_disconnected', agentId: null }] })
})
test('refuses groups and workforce work over HTTP, whatever the app shows', async () => {
  const no = { status: 503, code: 'guard_unhealthy' }
  await expect(app.client.post('/api/groups', { requestId: id(), name: 'G', agentIds: ['default', 'scout'] })).rejects.toMatchObject(no)
  await expect(app.client.post('/api/groups/g/messages', { requestId: id(), text: 'hi' })).rejects.toMatchObject(no)
  await expect(app.client.post('/api/tasks', { requestId: id(), title: 'x' })).rejects.toMatchObject(no)
})
test('the audit is paged, newest first, and can be filtered', async () => {
  for (const n of [1, 2, 3]) app.server.monitor.records.incident(`thing ${n}`)
  const first = await app.client.get('/api/security/audit?limit=2'); expect(first.items.map((i: any) => i.reason)).toEqual(['thing 3', 'thing 2'])
  expect((await app.client.get(`/api/security/audit?limit=2&before=${first.before}`))).toMatchObject({ items: [{ reason: 'thing 1' }], before: null })
  expect((await app.client.get('/api/security/audit?decision=block')).items).toEqual([]); await expect(app.client.get('/api/security/audit?decision=maybe')).rejects.toMatchObject({ status: 400 })
})
