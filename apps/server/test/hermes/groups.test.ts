import { afterAll, beforeAll, expect, test } from 'vitest'
import { id, startApp, type LiveSocket, type TestApp } from '../support/app.ts'
import { startFakeModel, type FakeModel } from '../support/fake-model.ts'
import { HermesSandbox } from '../support/sandbox.ts'
import { until } from '../support/until.ts'

let model: FakeModel, hermes: HermesSandbox, app: TestApp, live: LiveSocket
beforeAll(async () => {
  model = await startFakeModel()
  hermes = await new HermesSandbox({ modelUrl: model.url, agents: ['researcher', 'writer'] }).start()
  app = await startApp({ bin: hermes.bin })
  live = await app.client.socket()
})
afterAll(async () => { await app?.stop(); await hermes?.destroy(); await model?.close() })

const create = async (name = 'Team') => (await app.client.post('/api/groups', { requestId: id(), name, agentIds: ['researcher', 'writer'] })).id as string
const settled = (g: string) => until(async () => { const s = await app.client.get(`/api/groups/${g}`); return !s.working && s })

test('creates one group per request id and lists it', async () => {
  const body = { requestId: id(), name: 'Solo', agentIds: ['researcher', 'writer'] }
  const a = await app.client.post('/api/groups', body), b = await app.client.post('/api/groups', body)
  expect(b.id).toBe(a.id)
  expect((await app.client.get('/api/groups')).groups.filter((g: any) => g.name === 'Solo')).toMatchObject([{ id: a.id, agentIds: ['researcher', 'writer'] }])
})
test('refuses a group with unknown agents or fewer than two', async () => {
  await expect(app.client.post('/api/groups', { requestId: id(), name: 'X', agentIds: ['researcher', 'ghost'] })).rejects.toMatchObject({ status: 404, code: 'agent_not_found' })
  await expect(app.client.post('/api/groups', { requestId: id(), name: 'X', agentIds: ['researcher'] })).rejects.toMatchObject({ status: 400 })
})
test('agents answer a group message, and the discussion ends by itself', async () => {
  const g = await create()
  const message = { requestId: id(), text: 'hello team' }
  await app.client.post(`/api/groups/${g}/messages`, message)
  await app.client.post(`/api/groups/${g}/messages`, message)
  await until(async () => (await app.client.get(`/api/groups/${g}/messages`)).messages.some((m: any) => m.kind === 'agent'))
  await settled(g)
  const { messages } = await app.client.get(`/api/groups/${g}/messages`)
  expect(messages.filter((m: any) => m.kind === 'user')).toMatchObject([{ text: 'hello team', agentId: null }])
  const replies = messages.filter((m: any) => m.kind === 'agent')
  expect(replies.length).toBeGreaterThanOrEqual(1); expect(replies.length).toBeLessThanOrEqual(10)
  expect(live.events).toContainEqual({ type: 'groups.changed', groupIds: [g] })
  expect(await app.client.get(`/api/groups/${g}`)).toMatchObject({ maxRounds: 3 })
})
test('reads new group messages after a position, and older ones before it', async () => {
  const g = await create()
  await app.client.post(`/api/groups/${g}/messages`, { requestId: id(), text: 'first' }); await until(async () => (await app.client.get(`/api/groups/${g}`)).latestSeq > 2); await settled(g)
  const all = await app.client.get(`/api/groups/${g}/messages`)
  expect((await app.client.get(`/api/groups/${g}/messages?after=${all.latestSeq}`)).messages).toEqual([])
  expect((await app.client.get(`/api/groups/${g}/messages?after=0`)).messages).toEqual(all.messages)
  expect((await app.client.get(`/api/groups/${g}/messages?before=${all.messages[0].seq + 1}`))).toMatchObject({ messages: [{ text: 'first' }], older: null })
})
test('an approval inside a group is asked and answered', async () => {
  const g = await create()
  await app.client.post(`/api/groups/${g}/messages`, { requestId: id(), text: '@researcher [[tool terminal {"command":"rm -rf /tmp/abc"}]]' })
  const decision = await until(async () => (await app.client.get('/api/decisions')).decisions.find((d: any) => d.groupId === g))
  expect(decision).toMatchObject({ kind: 'approval', agentId: 'researcher', action: 'rm -rf /tmp/abc', choices: ['once', 'deny'] })
  await app.client.answer(decision, { choice: 'once' })
  await until(async () => (await app.client.get(`/api/groups/${g}/messages`)).messages.some((m: any) => /approved by the user/.test(m.text)))
  expect((await app.client.get('/api/decisions')).decisions.filter((d: any) => d.id === decision.id)).toEqual([])
})
test('separate topics in one group; renamed, given a purpose, given other members, and disbanded', async () => {
  const g = await create('Before'), say = (text: string, topicId?: string) => app.client.post(`/api/groups/${g}/messages`, { requestId: id(), text, topicId }).then(r => r.topicId)
  const one = await say('about prices'); await until(async () => (await app.client.get(`/api/groups/${g}`)).latestSeq > 2); await settled(g); const two = await say('about design'); await until(async () => (await app.client.get(`/api/groups/${g}/messages?topicId=${two}`)).messages.length > 1); await settled(g); expect(await say('and discounts', one)).toBe(one)
  await until(async () => { const { messages } = await app.client.get(`/api/groups/${g}/messages?topicId=${one}`); return messages.findIndex((m: any) => m.text === 'and discounts') < messages.length - 1 }); await settled(g) // it has to start before it can end
  expect((await app.client.get(`/api/groups/${g}`)).topics).toMatchObject([{ id: two, title: 'about design' }, { id: one, title: 'about prices' }]); expect((await app.client.get(`/api/groups/${g}/messages?topicId=${one}`)).messages.filter((m: any) => m.kind === 'user').map((m: any) => m.text)).toEqual(['about prices', 'and discounts'])
  await app.client.patch(`/api/groups/${g}`, { requestId: id(), name: 'After', purpose: 'Win clients', agentIds: ['default', 'writer'] }); expect(await app.client.get(`/api/groups/${g}`)).toMatchObject({ name: 'After', purpose: 'Win clients', agentIds: ['default', 'writer'], leadAgentId: 'default' })
  await app.client.patch(`/api/groups/${g}`, { requestId: id(), agentIds: ['researcher', 'writer'] }); expect(await app.client.get(`/api/groups/${g}`)).toMatchObject({ purpose: 'Win clients', agentIds: ['researcher', 'writer'], leadAgentId: null })
  await app.client.delete(`/api/groups/${g}?requestId=${id()}`); expect((await app.client.get('/api/groups')).groups.map((x: any) => x.id)).not.toContain(g)
}, 60_000)
test('stops a group that is working', async () => {
  const g = await create()
  await app.client.post(`/api/groups/${g}/messages`, { requestId: id(), text: '[[slow 200]]' })
  await until(async () => (await app.client.get(`/api/groups/${g}`)).activeAgentIds.length)
  await app.client.post(`/api/groups/${g}/stop`)
  await settled(g)
  const mine = async () => (await app.client.get('/api/activity?limit=100')).items.filter((i: any) => i.groupId === g).map((i: any) => i.kind)
  await until(async () => (await mine()).includes('group.notice'))
  expect(await mine()).toEqual(['group.notice', 'group.user'])
})
