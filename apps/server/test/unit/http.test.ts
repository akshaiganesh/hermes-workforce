import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'
import { afterEach, beforeEach, expect, test } from 'vitest'
import WebSocket from 'ws'
import { ApiClient, startApp, type TestApp } from '../support/app.ts'
import { until } from '../support/until.ts'

let app: TestApp
beforeEach(async () => { app = await startApp() })
afterEach(() => app.stop())

/** fetch() will not send a chosen Host header, so use the plain HTTP client. */
const raw = (path: string, headers: Record<string, string>, method = 'GET') => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
  const req = http.request(app.url + path, { method, headers }, res => { let body = ''; res.on('data', d => { body += d }); res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body })) })
  req.on('error', reject); req.end()
})
const upgrade = (headers: Record<string, string>) => new Promise<number>(resolve => {
  const ws = new WebSocket(app.url.replace('http', 'ws') + '/api/events', { headers })
  ws.on('open', () => { ws.close(); resolve(101) }); ws.on('unexpected-response', (_, res) => resolve(res.statusCode!)); ws.on('error', () => {})
})

test('nothing but health and pairing works without a paired device', async () => {
  const stranger = new ApiClient(app.url)
  for (const path of ['/api/me', '/api/agents', '/api/decisions', '/api/groups', '/api/tasks', '/api/activity', '/api/devices', '/api/openapi.json', '/api/agents/default/conversations'])
    await expect(stranger.get(path), path).rejects.toMatchObject({ status: 401, code: 'not_paired' })
  expect(await upgrade({})).toBe(401)
  expect(await stranger.get('/healthz')).toEqual({ ok: true })
})
test('every route in the API description except pairing needs a device', async () => {
  const { paths } = await app.client.get('/api/openapi.json')
  const open: string[] = []
  for (const [path, methods] of Object.entries<object>(paths)) for (const method of Object.keys(methods)) {
    const { status } = await raw(path.replace(/\{\w+\}/g, 'x'), {}, method.toUpperCase())
    if (status !== 401) open.push(`${method} ${path}`)
  }
  expect(Object.keys(paths).length).toBeGreaterThan(15)
  expect(open.sort()).toEqual(['get /healthz', 'get /readyz', 'post /api/pair'])
})
test('requests for another host name are refused', async () => {
  expect((await raw('/healthz', { host: 'evil.example' })).status).toBe(421)
  expect((await raw('/healthz', { host: 'workforce.test' })).status).toBe(200)
})
test('requests from another website are refused, even with a valid device', async () => {
  const auth = { authorization: `Bearer ${app.client.token}` }
  expect((await raw('/api/me', { ...auth, origin: 'https://evil.example' })).status).toBe(403)
  expect((await raw('/api/me', { ...auth, origin: 'https://workforce.test' })).status).toBe(200)
  expect(await upgrade({ ...auth, origin: 'https://evil.example' })).toBe(403)
  expect(await upgrade({ ...auth, origin: 'https://workforce.test' })).toBe(101)
})
test('pairing sets a cookie scripts cannot read; the cookie needs a known Origin to change anything', async () => {
  const response = await fetch(app.url + '/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: app.server.auth.createCode(), name: 'Browser' }) })
  const set = response.headers.get('set-cookie')!
  expect(set).toMatch(/^workforce_device=.+; Path=\/; HttpOnly; SameSite=Strict; Secure; Max-Age=\d+$/)
  const cookie = set.split(';')[0]!
  expect((await raw('/api/me', { cookie })).status).toBe(200)
  expect((await raw('/api/devices/none', { cookie }, 'DELETE')).status).toBe(403)
  expect((await raw('/api/devices/none', { cookie, origin: 'https://workforce.test' }, 'DELETE')).status).toBe(404)
  expect(await upgrade({ cookie })).toBe(403)
  expect(await upgrade({ cookie, origin: 'https://workforce.test' })).toBe(101)
})
test('removing a device signs it out and closes its live connection at once', async () => {
  const other = new ApiClient(app.url)
  const { deviceId, token } = await other.post('/api/pair', { code: app.server.auth.createCode(), name: 'Lost phone' })
  other.token = token
  const socket = await other.socket()
  await app.client.delete(`/api/devices/${deviceId}`)
  await until(() => socket.closeCode)
  expect(socket.closeCode).toBe(4401)
  await expect(other.get('/api/me')).rejects.toMatchObject({ status: 401 })
})
test('says plainly that Hermes is unreachable', async () => {
  await expect(app.client.get('/api/agents')).rejects.toMatchObject({ status: 503, code: 'hermes_unavailable' })
  expect(await app.client.get('/api/me')).toMatchObject({ hermes: 'disconnected' })
  expect((await raw('/readyz', {})).status).toBe(503)
})
test('bad input gets a clear 400 and unknown paths a 404, in the same shape', async () => {
  await expect(app.client.post('/api/pair', { code: 5 })).rejects.toMatchObject({ status: 400, code: 'invalid_request' })
  await expect(app.client.get('/api/nope')).rejects.toMatchObject({ status: 404, code: 'not_found' })
  await expect(app.client.post('/api/tasks', { title: 'x' })).rejects.toMatchObject({ status: 400 })
})
test('private answers are never cached', async () => {
  expect((await raw('/api/me', { authorization: `Bearer ${app.client.token}` })).headers['cache-control']).toBe('private, no-store')
})
test('the data folder and database are readable only by the owner', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'wf-data-')), dataDir = join(parent, 'data')
  const own = await startApp({ dataDir }); await own.stop()
  expect(statSync(dataDir).mode & 0o777).toBe(0o700)
  expect(statSync(join(dataDir, 'workforce.db')).mode & 0o777).toBe(0o600)
  rmSync(parent, { recursive: true })
})
