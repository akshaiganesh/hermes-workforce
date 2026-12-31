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
