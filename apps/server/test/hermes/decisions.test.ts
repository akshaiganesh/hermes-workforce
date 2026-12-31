import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { id, startApp, type LiveSocket, type TestApp } from '../support/app.ts'
import { startFakeModel, type FakeModel } from '../support/fake-model.ts'
import { HermesSandbox } from '../support/sandbox.ts'
import { until } from '../support/until.ts'

let model: FakeModel, hermes: HermesSandbox, app: TestApp, live: LiveSocket
const base = '/api/agents/default/conversations'

beforeAll(async () => {
  model = await startFakeModel()
  hermes = await new HermesSandbox({ modelUrl: model.url }).start()
  app = await startApp({ bin: hermes.bin })
  live = await app.client.socket()
})
afterAll(async () => { await app?.stop(); await hermes?.destroy(); await model?.close() })

/** Ask an agent to delete a real folder in the sandbox, which Hermes must ask about. */
async function risky(name: string) {
  const folder = join(hermes.home, name); mkdirSync(folder)
  const command = `rm -rf ${folder}`
  const c = (await app.client.post(base, { requestId: id(), title: name })).id as string
  await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: `[[tool terminal {"command":"${command}"}]]` })
  const decision = await until(async () => (await app.client.get('/api/decisions')).decisions.find((d: any) => d.conversationId === c))
  return { c, folder, command, decision }
}

test('asks before a risky action, showing exactly what would run, and runs it once approved', async () => {
  const { c, folder, command, decision } = await risky('one')
  expect(decision).toMatchObject({ kind: 'approval', agentId: 'default', action: command, choices: ['once', 'deny'], state: 'pending', hidden: false, tool: 'terminal' })
  expect(decision.consequence).toContain('your user')
  expect(decision.expiresAt).toBeGreaterThan(Date.now())
  expect(live.events).toContainEqual({ type: 'decision.needed', decision })
  expect(existsSync(folder)).toBe(true)
  await live.watch('default', c)
  await app.client.answer(decision, { choice: 'once' })
  await live.turnEnd(c)
  expect(existsSync(folder)).toBe(false)
  expect(live.events).toContainEqual({ type: 'decision.settled', id: decision.id })
})
test('a refused action does not run', async () => {
  const { c, folder, decision } = await risky('two'); await live.watch('default', c)
  await app.client.answer(decision, { choice: 'deny' })
  await live.turnEnd(c)
  expect(existsSync(folder)).toBe(true)
})
test('only the first of two answers counts', async () => {
  const { decision } = await risky('three')
  const results = await Promise.allSettled([1, 2].map(() => app.client.answer(decision, { choice: 'deny' })))
  expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected'])
  await expect(app.client.answer(decision, { choice: 'once' })).rejects.toMatchObject({ status: 410, code: 'decision_closed' })
})
test('answers Hermes did not offer are refused, and so is a rule for the whole chat or for ever', async () => {
  const { decision } = await risky('four')
  for (const choice of ['always', 'session', 'yes']) await expect(app.client.answer(decision, { choice })).rejects.toMatchObject({ status: 400, code: 'invalid_choice' })
  await app.client.answer(decision, { choice: 'deny' })
})
test('stopping the reply withdraws its approval', async () => {
  const { c, folder, decision } = await risky('five')
  await app.client.post(`${base}/${c}/interrupt`)
  await until(async () => !(await app.client.get('/api/decisions')).decisions.some((d: any) => d.id === decision.id))
  expect(existsSync(folder)).toBe(true)
})
test('a restarted backend still shows and can answer a waiting approval', async () => {
  const { folder, decision } = await risky('six')
  const other = await startApp({ bin: hermes.bin })
  const found = await until(async () => (await other.client.get('/api/decisions')).decisions.find((d: any) => d.id === decision.id))
  expect(found).toMatchObject({ action: decision.action, expiresAt: decision.expiresAt })
  await other.client.answer(decision, { choice: 'once' })
  await until(() => !existsSync(folder))
  await until(async () => !(await app.client.get('/api/decisions')).decisions.some((d: any) => d.id === decision.id))
  // The one that answered knows how it ended; the other does not guess.
  expect((await other.client.get('/api/decisions/history')).decisions[0]).toMatchObject({ id: decision.id, state: 'approved', answer: 'once' }); expect((await app.client.get('/api/decisions/history')).decisions[0]).toMatchObject({ id: decision.id, state: 'closed', answer: null })
  await other.stop()
})
test("answers an agent's question", async () => {
  const c = (await app.client.post(base, { requestId: id(), title: 'Q' })).id; await live.watch('default', c)
  await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: '[[tool clarify {"questions":[{"question":"Which city?","choices":["London","Paris"]}]}]]' })
  const question = await until(async () => (await app.client.get('/api/decisions')).decisions.find((d: any) => d.conversationId === c))
  expect(question).toMatchObject({ kind: 'question', action: 'Which city?' })
  await app.client.answer(question, { answer: 'Paris' })
  expect((await live.turnEnd(c)).kind === 'turn.finished' && live.text(c)).toContain('Paris')
})
test('decisions appear in the activity timeline', async () => {
  const { items } = await app.client.get('/api/activity?limit=100')
  expect(items.map((i: any) => i.kind)).toEqual(expect.arrayContaining(['approval.asked', 'approval.approved', 'approval.denied', 'question.answered', 'turn.started', 'turn.finished', 'tool.started']))
})
test('an unanswered approval expires, disappears and never runs', async () => {
  await hermes.cli('config', 'set', 'approvals.timeout', '3')
  await hermes.stopGateway('SIGTERM'); await hermes.startGateway(); await app.server.hermes.ready(20_000)
  const { folder, decision } = await risky('seven')
  expect(decision.expiresAt - decision.createdAt).toBe(3000)
  await until(async () => !(await app.client.get('/api/decisions')).decisions.some((d: any) => d.id === decision.id))
  await expect(app.client.answer(decision, { choice: 'once' })).rejects.toMatchObject({ status: 410 })
  expect(existsSync(folder)).toBe(true); expect((await app.client.get('/api/decisions/history')).decisions[0]).toMatchObject({ id: decision.id, state: 'expired', answer: null })
}, 60_000)
