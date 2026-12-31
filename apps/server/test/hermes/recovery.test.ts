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

test('survives a Hermes crash and restart without the browser reconnecting', async () => {
  const c = (await app.client.post(base, { requestId: id(), title: 'Survivor' })).id
  await live.watch('default', c)
  await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: 'before' }); await live.turnEnd(c)

  await hermes.stopGateway('SIGKILL')
  await until(() => live.events.some(e => e.type === 'status' && e.hermes === 'disconnected'))
  await expect(app.client.post(`${base}/${c}/messages`, { requestId: id(), text: 'lost?' })).rejects.toMatchObject({ status: 503 })
  const from = live.events.length
  await hermes.startGateway()
  await until(() => live.events.slice(from).some(e => e.type === 'status' && e.hermes === 'connected'), 25_000)
  await until(() => live.events.slice(from).some(e => e.type === 'conversation.state' && e.state.id === c))

  await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: 'after' })
  expect(await live.turnEnd(c, 2)).toMatchObject({ outcome: 'completed' })
  const { messages } = await app.client.get(`${base}/${c}/messages`)
  expect(messages.map((m: any) => m.text)).toEqual(['before', 'Echo: before', 'after', 'Echo: after'])
}, 60_000)

test('a dropped link to Hermes loses no text', async () => {
  const c = (await app.client.post(base, { requestId: id(), title: 'Drop' })).id
  await live.watch('default', c)
  await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: '[[slow 40]]' })
  await until(() => live.text(c).includes('word5'))
  const link = (app.server.hermes as any).socket
  link.terminate() // what a network failure looks like
  await live.turnEnd(c)
  expect(live.text(c)).toBe(Array.from({ length: 40 }, (_, i) => `word${i} `).join(''))
})

test('a reply cut off by a Hermes crash is reported as lost and never repeated; the chat takes nothing more, and a new one works', async () => {
  const c = (await app.client.post(base, { requestId: id(), title: 'Cut off' })).id, state = () => app.client.get(`${base}/${c}`)
  await live.watch('default', c); await app.client.post(`${base}/${c}/messages`, { requestId: id(), text: '[[slow 400]]' }); await until(() => live.text(c).includes('word5'))
  await hermes.stopGateway('SIGKILL'); const from = live.events.length; await hermes.startGateway(); await until(() => live.events.slice(from).some(e => e.type === 'conversation.state' && e.state.id === c && e.state.lost.length === 1), 25_000)
  expect(await state()).toMatchObject({ running: false, lost: [{ text: '[[slow 400]]' }] }); await expect(app.client.post(`${base}/${c}/messages`, { requestId: id(), text: 'after' })).rejects.toMatchObject({ status: 409 })
  expect((await app.client.get(`${base}/${c}/messages`)).messages.map((m: any) => m.text)).toEqual(['[[slow 400]]'])
  const next = (await app.client.post(base, { requestId: id() })).id; await live.watch('default', next); await app.client.post(`${base}/${next}/messages`, { requestId: id(), text: 'again' }); expect(await live.turnEnd(next)).toMatchObject({ outcome: 'completed' })
}, 60_000)
