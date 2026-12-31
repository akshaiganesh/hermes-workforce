import { afterAll, beforeAll, expect, test } from 'vitest'
import { HermesConnection } from '../../src/hermes/connection.ts'
import { startFakeModel, type FakeModel } from '../support/fake-model.ts'
import { HermesSandbox } from '../support/sandbox.ts'
import { until } from '../support/until.ts'

let model: FakeModel, hermes: HermesSandbox, connection: HermesConnection
const events: any[] = []

beforeAll(async () => {
  model = await startFakeModel()
  hermes = await new HermesSandbox({ modelUrl: model.url }).start()
  connection = new HermesConnection({ bin: hermes.bin })
  connection.on('event', event => events.push(event))
  connection.start()
  await connection.ready(20_000)
})
afterAll(async () => { connection?.stop(); await hermes?.destroy(); await model?.close() })

test('lists the agents Hermes serves', async () => {
  const { profiles } = await connection.request<any>('profiles.list')
  expect(profiles.map((p: any) => p.name)).toEqual(['default'])
})

test('delivers streaming events for a prompt', async () => {
  const { session_id } = await connection.request<any>('session.create', { profile: 'default', source: 'gui' })
  await connection.request('prompt.submit', { profile: 'default', session_id, text: 'hello', input_id: crypto.randomUUID() })
  await until(() => events.some(e => e.type === 'message.complete' && e.session_id === session_id))
  expect(events.filter(e => e.type === 'message.delta').map(e => e.payload.text).join('')).toContain('Echo: hello')
})

test('a refused request keeps the reason Hermes gave', async () => {
  await expect(connection.request('session.resume', { profile: 'default', session_id: 'nope' })).rejects.toMatchObject({ name: 'JsonRpcGatewayError' })
})

test('fails fast while the gateway is down, then reconnects by itself', async () => {
  const states: string[] = []
  connection.on('state', s => states.push(s))
  await hermes.stopGateway('SIGTERM')
  await until(() => !connection.connected)
  await expect(connection.request('profiles.list')).rejects.toMatchObject({ code: 'hermes_unavailable' })
  await hermes.startGateway()
  await connection.ready(20_000)
  expect((await connection.request<any>('profiles.list')).profiles).toHaveLength(1)
  expect(states).toEqual(['disconnected', 'connected'])
})
