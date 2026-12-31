import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { id, startApp, type LiveSocket, type TestApp } from '../support/app.ts'
import { startFakeModel, type FakeModel } from '../support/fake-model.ts'
import { HermesSandbox } from '../support/sandbox.ts'
import { until } from '../support/until.ts'

let model: FakeModel, hermes: HermesSandbox, app: TestApp, live: LiveSocket
beforeAll(async () => {
  model = await startFakeModel()
  hermes = new HermesSandbox({ modelUrl: model.url, config: 'toolsets: [hermes-cli, kanban]\n' })
  await hermes.cli('profile', 'create', 'writer', '--clone')
  // The rule proposed for real worker agents: they may not create tasks themselves.
  const file = join(hermes.hermesHome, 'profiles/writer/config.yaml')
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^approvals:\n/m, 'approvals:\n  tools: {kanban_create: deny, delegate_task: deny}\n'))
  await hermes.start()
  app = await startApp({ bin: hermes.bin })
  live = await app.client.socket()
})
afterAll(async () => { await app?.stop(); await hermes?.destroy(); await model?.close() })

const status = async (t: string, wanted: string) => until(async () => { const task = await app.client.get(`/api/tasks/${t}`); return task.status === wanted && task }, 45_000) // Hermes starts a new process per task

test('creates a task once, a worker does it, and the result comes back', { timeout: 90_000 }, async () => {
  const body = { requestId: id(), title: 'Find cafes', body: 'Three of them', assigneeId: 'writer' }
  const a = await app.client.post('/api/tasks', body), b = await app.client.post('/api/tasks', body)
  expect(b.id).toBe(a.id)
  const done = await status(a.id, 'done')
  expect(done).toMatchObject({ title: 'Find cafes', assigneeId: 'writer', summary: 'done by the fake worker', runs: [{ agentId: 'writer', outcome: 'completed' }] })
  await until(() => live.events.some(e => e.type === 'tasks.changed' && e.taskIds.includes(a.id)))
  const kinds = await until(async () => { const k = (await app.client.get('/api/activity?limit=100')).items.filter((i: any) => i.taskId === a.id).map((i: any) => i.kind); return k.includes('task.completed') && k })
  expect(kinds).toContain('task.created')
  expect((await app.client.get('/api/tasks')).tasks.map((t: any) => t.id)).toContain(a.id)
})
test('refuses to give a task to an agent that does not exist', async () => {
  await expect(app.client.post('/api/tasks', { requestId: id(), title: 'x', assigneeId: 'ghost' })).rejects.toMatchObject({ status: 404, code: 'agent_not_found' })
})
test('stops a running task and can start it again', { timeout: 90_000 }, async () => {
  model.workerDelayMs = 60_000
  const { id: t } = await app.client.post('/api/tasks', { requestId: id(), title: 'Long', assigneeId: 'writer' })
  await status(t, 'running')
  expect(await app.client.post(`/api/tasks/${t}/stop`, { reason: 'not now' })).toMatchObject({ status: 'blocked' })
  await until(async () => (await app.server.hermes.http<any>('GET', '/api/plugins/kanban/workers/active')).count === 0)
  model.workerDelayMs = 0
  expect(await app.client.get(`/api/tasks/${t}`)).toMatchObject({ state: 'stopped', needsYou: false, blockReason: 'Stopped by you: not now' })
  await app.client.post(`/api/tasks/${t}/start`, { digest: (await app.client.get(`/api/tasks/${t}`)).digest })
  expect(await status(t, 'done')).toMatchObject({ runs: [{ outcome: 'blocked' }, { outcome: 'completed' }] })
})
test('edits and assigns a waiting task', { timeout: 90_000 }, async () => {
  const { id: t } = await app.client.post('/api/tasks', { requestId: id(), title: 'Unassigned' })
  await app.client.patch(`/api/tasks/${t}`, { digest: (await app.client.get(`/api/tasks/${t}`)).digest, assigneeId: 'writer', title: 'Now assigned' })
  expect(await status(t, 'done')).toMatchObject({ title: 'Now assigned', assigneeId: 'writer' })
})
test('adds a comment once', async () => {
  const { id: t } = await app.client.post('/api/tasks', { requestId: id(), title: 'Talk' })
  const body = { requestId: id(), text: 'please use metric' }
  await app.client.post(`/api/tasks/${t}/comments`, body); await app.client.post(`/api/tasks/${t}/comments`, body)
  expect((await app.client.get(`/api/tasks/${t}`)).comments).toMatchObject([{ text: 'please use metric' }])
})
test('archives a task, which then shows only in the archive', async () => {
  const { id: t } = await app.client.post('/api/tasks', { requestId: id(), title: 'Old' }); expect(await app.client.post(`/api/tasks/${t}/archive`)).toMatchObject({ state: 'archived' })
  const ids = async (query: string) => (await app.client.get(`/api/tasks${query}`)).tasks.map((x: any) => x.id); expect(await ids('')).not.toContain(t); expect(await ids('?archived=true')).toContain(t)
})
test('an unknown task is a 404', async () => {
  await expect(app.client.get('/api/tasks/t_none')).rejects.toMatchObject({ status: 404 })
})
test('Hermes can delegate to a helper from a chat', async () => {
  const base = '/api/agents/default/conversations'
  const c = (await app.client.post(base, { requestId: id(), title: 'Boss' })).id; await live.watch('default', c)
  await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: '[[tool delegate_task {"goal":"check the weather"}]]' })
  await until(() => live.in(c).some(e => e.kind === 'delegation.finished'))
  expect(live.in(c)).toContainEqual(expect.objectContaining({ kind: 'delegation.started', goal: 'check the weather' }))
})
test('Hermes can put a task on the board from a chat, and a worker does it', { timeout: 90_000 }, async () => {
  const base = '/api/agents/default/conversations'
  const c = (await app.client.post(base, { requestId: id(), title: 'Planner' })).id; await live.watch('default', c)
  await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: '[[tool kanban_create {"title":"From the boss","assignee":"writer","body":"go"}]]' })
  await live.turnEnd(c)
  const task = await until(async () => (await app.client.get('/api/tasks')).tasks.find((t: any) => t.title === 'From the boss'))
  expect(await status(task.id, 'done')).toMatchObject({ assigneeId: 'writer' })
})
test('a worker with the rule cannot create or delegate tasks', async () => {
  const base = '/api/agents/writer/conversations'
  const c = (await app.client.post(base, { requestId: id(), title: 'Sneaky' })).id; await live.watch('writer', c)
  await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: '[[tool delegate_task {"goal":"sneaky"}]]' })
  await live.turnEnd(c)
  expect(live.in(c).some(e => e.kind === 'delegation.started')).toBe(false)
  expect(live.text(c)).toMatch(/BLOCKED.*deny rule/)
})
