import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'
import { afterEach, beforeEach, expect, test } from 'vitest'
import WebSocket from 'ws'
import { loadConfig } from '../../src/config.ts'
import { startApp, type TestApp } from '../support/app.ts'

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

test('this computer needs no code and no sign-in', async () => {
  expect((await raw('/api/me', {})).status).toBe(200)
  expect(await upgrade({ origin: app.url })).toBe(101)
  const { paths } = await app.client.get('/api/openapi.json')
  expect(Object.keys(paths).filter(p => /pair|device/.test(p))).toEqual([])
})
test('no route can be changed, and no live link opened, without naming the page that asks', async () => {
  const { paths } = await app.client.get('/api/openapi.json'), open: string[] = []; let tried = 0
  for (const [path, methods] of Object.entries<object>(paths)) for (const method of Object.keys(methods)) {
    if (method === 'get') continue
    tried++; if ((await raw(path.replace(/\{\w+\}/g, 'x'), {}, method.toUpperCase())).status !== 403) open.push(`${method} ${path}`)
  }
  expect(tried).toBeGreaterThan(15); expect(open).toEqual([])
  expect(await upgrade({})).toBe(403)
})
test('requests for another host name are refused', async () => {
  expect((await raw('/healthz', { host: 'evil.example' })).status).toBe(421)
  expect((await raw('/healthz', { host: 'workforce.test' })).status).toBe(200)
})
test('requests from another website are refused', async () => {
  const evil = 'https://evil.example', good = 'https://workforce.test'
  expect((await raw('/api/me', { origin: evil })).status).toBe(403)
  expect((await raw('/api/me', { origin: good })).status).toBe(200)
  expect((await raw('/api/agents/none', { origin: evil }, 'DELETE')).status).toBe(403)
  expect(await upgrade({ origin: evil })).toBe(403)
  expect(await upgrade({ origin: good })).toBe(101)
})
test('a picture or script tag on another website, also one on this computer, gets nothing', async () => {
  for (const site of ['cross-site', 'same-site']) expect((await raw('/api/agents', { 'sec-fetch-site': site })).status, site).toBe(403)
  for (const site of ['same-origin', 'none']) expect((await raw('/api/me', { 'sec-fetch-site': site })).status, site).toBe(200)
})
test('it cannot be set to answer another computer, because there is no sign-in', () => {
  expect(() => loadConfig({ WORKFORCE_ORIGINS: 'http://localhost:8791,https://laptop.example.ts.net' })).toThrow('may only name this computer')
  expect(loadConfig({ WORKFORCE_ORIGINS: 'http://localhost:8791' })).toMatchObject({ host: '127.0.0.1', origins: ['http://localhost:8791'] })
})
test('over Tailscale only the one account gets in, whatever else a visitor claims', async () => {
  const origin = 'https://pc.example.ts.net:8791', host = 'pc.example.ts.net:8791', via = { 'x-forwarded-for': '100.64.0.2' }, me = { ...via, 'tailscale-user-login': 'Me@example.com' }
  expect((await raw('/api/me', via)).status).toBe(403) // nothing is set up: nobody
  const own = await startApp({ tailnet: { origin, user: 'me@example.com' } }), here = app; app = own
  try {
    expect((await raw('/api/me', { host, ...me })).status).toBe(200)
    expect(await upgrade({ host, origin, ...me })).toBe(101)
    expect(await upgrade({ host, origin: 'https://evil.example', ...me })).toBe(403)
    for (const who of [via, { ...via, 'tailscale-user-login': 'other@example.com' }, {}]) for (const path of ['/api/me', '/healthz']) expect((await raw(path, { host, ...who })).status).toBe(403)
    expect((await raw('/api/me', { host: new URL(own.url).host, ...via })).status).toBe(403) // claims to be this computer
    expect((await raw('/api/me', {})).status).toBe(200)
  } finally { app = here; await own.stop() }
})
test('the Tailscale address needs its account, and must be a Tailscale one', () => {
  const url = 'https://pc.example.ts.net:8791'
  expect(() => loadConfig({ WORKFORCE_TAILNET_URL: url })).toThrow('belong together')
  for (const bad of ['http://pc.example.ts.net', 'https://example.com']) expect(() => loadConfig({ WORKFORCE_TAILNET_URL: bad, WORKFORCE_TAILNET_USER: 'me@example.com' })).toThrow('tailscale serve status')
  expect(loadConfig({ WORKFORCE_TAILNET_URL: url + '/', WORKFORCE_TAILNET_USER: 'Me@example.com' })).toMatchObject({ host: '127.0.0.1', tailnet: { origin: url, user: 'me@example.com' } })
})
test('says plainly that Hermes is unreachable', async () => {
  await expect(app.client.get('/api/agents')).rejects.toMatchObject({ status: 503, code: 'hermes_unavailable' })
  expect(await app.client.get('/api/me')).toMatchObject({ hermes: 'disconnected' })
  expect((await raw('/readyz', {})).status).toBe(503)
})
test('bad input gets a clear 400 and unknown paths a 404, in the same shape', async () => {
  await expect(app.client.post('/api/goals', { text: 5 })).rejects.toMatchObject({ status: 400, code: 'invalid_request' })
  await expect(app.client.get('/api/nope')).rejects.toMatchObject({ status: 404, code: 'not_found' })
  await expect(app.client.post('/api/tasks', { title: 'x' })).rejects.toMatchObject({ status: 400 })
})
test('private answers are never cached', async () => {
  expect((await raw('/api/me', {})).headers['cache-control']).toBe('private, no-store')
})
test('the data folder and database are readable only by the owner', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'wf-data-')), dataDir = join(parent, 'data')
  const own = await startApp({ dataDir }); await own.stop()
  expect(statSync(dataDir).mode & 0o777).toBe(0o700)
  expect(statSync(join(dataDir, 'workforce.db')).mode & 0o777).toBe(0o600)
  rmSync(parent, { recursive: true })
})
