import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, test } from 'vitest'
import { createApi } from '../../src/api/client.ts'

const closers: (() => void)[] = []
afterEach(() => closers.splice(0).forEach(close => close()))

async function serve(handler: RequestListener): Promise<string> {
  const server = createServer(handler)
  closers.push(() => { server.closeAllConnections(); server.close() })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
const json = (status: number, body: unknown): RequestListener => (_, res) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))

test('returns the body of a successful answer', async () => {
  const api = createApi({ base: await serve(json(200, { hermes: 'connected', hermesTested: true })) })
  expect(await api.me()).toEqual({ hermes: 'connected', hermesTested: true })
})

test('sends a change as JSON', async () => {
  let seen = {}
  const base = await serve((req, res) => {
    let body = ''
    req.on('data', d => { body += d }).on('end', () => { seen = { method: req.method, url: req.url, type: req.headers['content-type'], body: JSON.parse(body) }; json(200, {})(req, res) })
  })
  await createApi({ base }).enableAgent('scout', true)
  expect(seen).toEqual({ method: 'POST', url: '/api/agents/scout/enabled', type: 'application/json', body: { enabled: true } })
})

test('a request without a body does not claim to have one', async () => {
  let type: string | undefined = 'unset'
  const base = await serve((req, res) => { type = req.headers['content-type']; json(200, { ok: true })(req, res) })
  await createApi({ base }).deleteAgent('a/b')
  expect(type).toBeUndefined()
})

test('ids are escaped in the address', async () => {
  let url = ''
  const base = await serve((req, res) => { url = req.url!; json(200, { ok: true })(req, res) })
  await createApi({ base }).deleteAgent('a/b')
  expect(url).toBe('/api/agents/a%2Fb')
})

test('a refusal keeps the code, status and words of the backend', async () => {
  const api = createApi({ base: await serve(json(409, { error: { code: 'agent_changed', message: 'It was changed.' } })) })
  await expect(api.enableAgent('scout', true)).rejects.toMatchObject({ code: 'agent_changed', status: 409, message: 'It was changed.' })
})

test('the proxy answering for a stopped backend counts as unreachable', async () => {
  const api = createApi({ base: await serve((_, res) => res.writeHead(502, { 'content-type': 'text/plain' }).end()) })
  await expect(api.me()).rejects.toMatchObject({ code: 'unreachable' })
})

test('no connection counts as unreachable', async () => {
  await expect(createApi({ base: 'http://127.0.0.1:1' }).me()).rejects.toMatchObject({ code: 'unreachable' })
})

test('a read that hangs gives up', async () => {
  const api = createApi({ base: await serve(() => {}), readTimeoutMs: 50 })
  await expect(api.me()).rejects.toMatchObject({ code: 'timeout' })
})

test('a page instead of data is an error, not data', async () => {
  const api = createApi({ base: await serve((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<html>')) })
  await expect(api.me()).rejects.toMatchObject({ code: 'unreachable' })
})
