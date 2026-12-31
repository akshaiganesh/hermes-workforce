import { afterAll, beforeAll, expect, test } from 'vitest'
import { id, startApp, type LiveSocket, type TestApp } from '../support/app.ts'
import { startFakeModel, type FakeModel } from '../support/fake-model.ts'
import { HermesSandbox } from '../support/sandbox.ts'
import { until } from '../support/until.ts'

let model: FakeModel, hermes: HermesSandbox, app: TestApp, live: LiveSocket
const base = '/api/agents/researcher/conversations'

beforeAll(async () => {
  model = await startFakeModel()
  hermes = await new HermesSandbox({ modelUrl: model.url, agents: ['researcher'] }).start()
  app = await startApp({ bin: hermes.bin })
  live = await app.client.socket()
})
afterAll(async () => { await app?.stop(); await hermes?.destroy(); await model?.close() })

const create = async (title = 'Chat') => (await app.client.post(base, { requestId: id(), title })).id as string
const send = (conversation: string, text: string, extra = {}) => app.client.post(`${base}/${conversation}/messages`, { requestId: id(), text, ...extra })
const prompts = () => model.requests.map(r => JSON.stringify(r.messages.at(-1)))

test('lists agents', async () => {
  expect((await app.client.get('/api/agents')).agents).toMatchObject([{ id: 'default', isDefault: true }, { id: 'researcher', isDefault: false }])
})
test('creating a conversation twice with one request id gives one conversation', async () => {
  const body = { requestId: id(), title: 'Once' }
  const [a, b] = [await app.client.post(base, body), await app.client.post(base, body)]
  expect(b.id).toBe(a.id)
  const { conversations } = await app.client.get(base)
  expect(conversations.filter((c: any) => c.title === 'Once')).toMatchObject([{ id: a.id, agentId: 'researcher', running: false }])
})
test('two conversations with the same title stay separate', async () => {
  const [a, b] = [await create('Twin'), await create('Twin')]
  expect(b).not.toBe(a)
  const titles = (await app.client.get(base)).conversations.filter((c: any) => [a, b].includes(c.id)).map((c: any) => c.title)
  expect(titles.sort()).toEqual(['Twin', 'Twin (2)'])
})
test('streams a reply, then keeps it in the history', async () => {
  const c = await create()
  expect(await live.watch('researcher', c)).toMatchObject({ running: false, live: null, decisions: [] })
  const requestId = id()
  await app.client.post(`${base}/${c}/messages`, { requestId, text: 'hello there' })
  expect(await live.turnEnd(c)).toMatchObject({ outcome: 'completed', text: 'Echo: hello there' })
  // Hermes may first report the message as waiting, for a moment.
  expect(live.in(c).filter((e: any) => e.kind !== 'queue')[0]).toEqual({ kind: 'turn.started', requestId, text: 'hello there' })
  expect(live.text(c)).toBe('Echo: hello there')
  const page = await app.client.get(`${base}/${c}/messages`)
  expect(page.messages).toMatchObject([{ role: 'user', text: 'hello there' }, { role: 'agent', text: 'Echo: hello there' }])
})
test('sending the same message again never runs it twice', async () => {
  const c = await create(); await live.watch('researcher', c)
  const body = { requestId: id(), text: 'exactly once please' }
  await Promise.all([1, 2, 3, 4].map(() => app.client.post(`${base}/${c}/messages`, body)))
  await live.turnEnd(c)
  await app.client.post(`${base}/${c}/messages`, body)
  await new Promise(r => setTimeout(r, 700))
  expect(prompts().filter(p => p.includes('exactly once please'))).toHaveLength(1)
})
test('pages back through history', async () => {
  const c = await create(); await live.watch('researcher', c)
  for (let i = 1; i <= 3; i++) { await send(c, `m${i}`); await live.turnEnd(c, i) }
  const latest = await app.client.get(`${base}/${c}/messages?limit=4`)
  expect(latest.messages.map((m: any) => m.text)).toEqual(['m2', 'Echo: m2', 'm3', 'Echo: m3'])
  const older = await app.client.get(`${base}/${c}/messages?limit=4&before=${encodeURIComponent(latest.older)}`)
  expect(older).toMatchObject({ messages: [{ text: 'm1' }, { text: 'Echo: m1' }], older: null })
})
test('stops a running reply', async () => {
  const c = await create(); await live.watch('researcher', c)
  await send(c, '[[slow 200]]')
  await until(() => live.text(c).length > 10)
  expect(await app.client.post(`${base}/${c}/interrupt`)).toEqual({ interrupted: true })
  expect(await live.turnEnd(c)).toMatchObject({ outcome: 'interrupted' })
  expect(await app.client.post(`${base}/${c}/interrupt`)).toEqual({ interrupted: false })
})
test('shows a failed reply as failed', async () => {
  const c = await create(); await live.watch('researcher', c)
  await send(c, '[[fail]]')
  expect(await live.turnEnd(c)).toMatchObject({ outcome: 'failed' })
})
test('opening a conversation mid-reply gives the text so far, then only what follows', async () => {
  const c = await create(); await live.watch('researcher', c)
  await send(c, '[[slow 25]]')
  await until(() => live.text(c).includes('word6'))
  const second = await app.client.socket()
  const state = await second.watch('researcher', c)
  expect(state).toMatchObject({ running: true, live: { text: expect.stringMatching(/^word0 .*word6/) } })
  await second.turnEnd(c)
  expect(state.live!.text + second.text(c)).toBe(Array.from({ length: 25 }, (_, i) => `word${i} `).join(''))
  second.ws.close()
})
test('a restarted backend picks up a reply already in progress', async () => {
  const c = await create(); await live.watch('researcher', c)
  await send(c, '[[slow 40]]')
  await until(() => live.text(c).includes('word3'))
  const other = await startApp({ bin: hermes.bin })
  const socket = await other.client.socket()
  const state = await socket.watch('researcher', c)
  expect(state.live?.text).toMatch(/^word0 word1 word2 word3/)
  await socket.turnEnd(c)
  expect(state.live!.text + socket.text(c)).toBe(Array.from({ length: 40 }, (_, i) => `word${i} `).join(''))
  await other.stop()
})
test('renames and archives a conversation', async () => {
  const c = await create('Before')
  await app.client.patch(`${base}/${c}`, { requestId: id(), title: 'After' })
  expect((await app.client.get(base)).conversations.find((x: any) => x.id === c)?.title).toBe('After')
  await app.client.patch(`${base}/${c}`, { requestId: id(), archived: true })
  expect((await app.client.get(base)).conversations.find((x: any) => x.id === c)).toBeUndefined()
})
test('renaming to a title already in use keeps both conversations', async () => {
  await create('Taken'); const c = await create('Other')
  await app.client.patch(`${base}/${c}`, { requestId: id(), title: 'Taken' })
  expect((await app.client.get(base)).conversations.find((x: any) => x.id === c)?.title).toBe('Taken (2)')
})
test('sends an image and a file with a message', async () => {
  const c = await create(); await live.watch('researcher', c)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  const image = await app.client.call('POST', `${base}/${c}/attachments?name=dot.png`, png)
  const file = await app.client.call('POST', `${base}/${c}/attachments?name=notes.txt`, Buffer.from('the secret word is banana'))
  expect([image, file]).toMatchObject([{ kind: 'image', name: 'dot.png' }, { kind: 'file', name: 'notes.txt', size: 25 }])
  await send(c, 'look at these', { attachmentIds: [image.id, file.id] })
  await live.turnEnd(c)
  const prompt = prompts().find(p => p.includes('look at these') && p.includes('banana'))!
  expect(prompt).toMatch(/image/)
  await expect(send(c, 'x', { attachmentIds: ['nope'] })).rejects.toMatchObject({ status: 404, code: 'attachment_not_found' })
  await expect(app.client.call('POST', `${base}/${c}/attachments?name=run.sh`, Buffer.from('echo'))).rejects.toMatchObject({ status: 415 })
})
test('an unknown conversation or agent is a 404', async () => {
  await expect(app.client.get(`${base}/nope`)).rejects.toMatchObject({ status: 404 })
  await expect(app.client.post('/api/agents/ghost/conversations', { requestId: id() })).rejects.toMatchObject({ status: 404 })
})
