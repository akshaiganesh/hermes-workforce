/** The real server on a random port, plus a small API client. */
import WebSocket from 'ws'
import type { ServerEvent } from '@workforce/protocol'
import type { BrowsersOptions } from '../../src/browser/browsers.ts'
import type { Plans } from '../../src/config.ts'
import { buildServer, type WorkforceServer } from '../../src/server.ts'
import type { Security } from '../../src/security/monitor.ts'
import { until } from './until.ts'

/** For tests of chats, groups and tasks themselves, on a Hermes without the guard. The security tests use the real monitor. */
export const NO_GUARD: Security = {
  guarded: () => false, members: () => [], require: async () => {}, requireAgents: () => {}, isWorkforceChat: () => false, requireChat: async () => {}, addChat: () => {}, chat: () => undefined, goals: () => [], nameGoal: () => {}, withdraw: () => {}, authorise: () => {}, isAuthorised: () => false, selfStart: () => null,
  accepted: () => false, run: () => undefined, note: () => null, received: () => [], asked: () => undefined, outcome: () => undefined,
}

export interface TestApp { server: WorkforceServer; url: string; client: ApiClient; stop(): Promise<void> }

export async function startApp(options: { bin?: string; dataDir?: string; token?: string; guarded?: boolean; plans?: Plans; browsers?: Partial<BrowsersOptions> } = {}): Promise<TestApp> {
  const server = await buildServer({ host: '127.0.0.1', port: 0, dataDir: options.dataDir ?? ':memory:', hermesBin: options.bin ?? '/bin/false', origins: ['https://workforce.test'], logLevel: 'silent', plans: options.plans ?? 'ask', browser: options.browsers?.engine ?? null }, { browsers: options.browsers, ...options.guarded ? {} : { security: NO_GUARD } })
  const url = await server.listen()
  const client = new ApiClient(url, options.token)
  if (!options.token) client.token = (await client.post('/api/pair', { code: server.auth.createCode(), name: 'Test' })).token
  if (options.bin) await server.hermes.ready(20_000)
  return { server, url, client, stop: () => server.close() }
}

export class ApiClient {
  constructor(readonly url: string, public token = '') {}

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<any> {
    const raw = Buffer.isBuffer(body)
    const response = await fetch(this.url + path, {
      method, headers: { ...(this.token && { authorization: `Bearer ${this.token}` }), ...(body !== undefined && { 'content-type': raw ? 'application/octet-stream' : 'application/json' }), ...headers },
      body: body === undefined ? undefined : raw ? new Uint8Array(body as Buffer) : JSON.stringify(body),
    })
    const json = await response.json().catch(() => null) as any
    if (!response.ok) throw Object.assign(new Error(`${response.status} ${JSON.stringify(json)}`), { status: response.status, code: json?.error?.code })
    return json
  }
  get(path: string) { return this.call('GET', path) }
  post(path: string, body: unknown = {}) { return this.call('POST', path, body) }
  patch(path: string, body: unknown) { return this.call('PATCH', path, body) }
  delete(path: string) { return this.call('DELETE', path) }
  /** Answers exactly what was shown, as the web app does. */
  answer(decision: { id: string; digest: string }, answer: { choice?: string; answer?: string }) { return this.post(`/api/decisions/${decision.id}`, { digest: decision.digest, ...answer }) }

  async socket(): Promise<LiveSocket> {
    const ws = new WebSocket(this.url.replace('http', 'ws') + '/api/events', { headers: { authorization: `Bearer ${this.token}` } })
    const live = new LiveSocket(ws)
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })
    return live
  }
}

export class LiveSocket {
  readonly events: ServerEvent[] = []
  closeCode: number | undefined
  constructor(readonly ws: WebSocket) {
    ws.on('message', data => this.events.push(JSON.parse(String(data))))
    ws.on('close', code => { this.closeCode = code })
  }
  send(event: object) { this.ws.send(JSON.stringify(event)) }
  /** Everything that happened in one conversation, in order. */
  in(conversationId: string) { return this.events.flatMap(e => e.type === 'conversation.event' && e.conversationId === conversationId ? [e.event] : []) }
  async watch(agentId: string, conversationId: string) {
    const from = this.events.length
    this.send({ type: 'watch', agentId, conversationId })
    const found = await until(() => this.events.slice(from).find(e => e.type === 'conversation.state' && e.state.id === conversationId))
    return (found as Extract<ServerEvent, { type: 'conversation.state' }>).state
  }
  turnEnd(conversationId: string, nth = 1) { return until(() => this.in(conversationId).filter(e => e.kind === 'turn.finished')[nth - 1]) }
  text(conversationId: string) { return this.in(conversationId).flatMap(e => e.kind === 'text' ? [e.text] : []).join('') }
}

export const id = () => crypto.randomUUID()
