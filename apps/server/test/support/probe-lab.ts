/** A throwaway Hermes with the probe plugin instead of the guard: for questions about Hermes itself. */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import readline from 'node:readline'
import { homeOf } from '../../src/security/files.ts'
import { id, startApp, type LiveSocket, type TestApp } from './app.ts'
import { openAi } from './guarded-lab.ts'
import { HermesSandbox } from './sandbox.ts'
import { ScriptedModel } from './scripted-model.ts'
import { until } from './until.ts'

const TEST_ONLY = 'security: {allow_lazy_installs: false}\ntelemetry:\n  shared_metrics: {enabled: false, send: false}\n'
export interface Agent { settings: string; memory?: string; profile?: string }

export class ProbeLab {
  readonly model = new ScriptedModel()
  hermes!: HermesSandbox; app!: TestApp; live!: LiveSocket
  constructor(private readonly agents: Record<string, Agent>, private readonly env = '') {}

  async start(): Promise<this> {
    await this.model.start(); this.hermes = new HermesSandbox({ modelUrl: this.model.url })
    for (const [name, a] of Object.entries(this.agents)) {
      const home = homeOf(this.hermes.hermesHome, name); mkdirSync(join(home, 'memories'), { recursive: true })
      writeFileSync(join(home, 'config.yaml'), openAi(this.model.url) + TEST_ONLY + 'plugins: {enabled: [probe]}\n' + a.settings)
      cpSync(join(import.meta.dirname, 'probe'), join(home, 'plugins/probe'), { recursive: true, filter: p => !p.includes('__pycache__') })
      writeFileSync(join(home, 'SOUL.md'), `You are ${name}. IDENTITY-${name}\n`)
      if (a.memory) writeFileSync(join(home, 'memories/MEMORY.md'), a.memory); if (a.profile) writeFileSync(join(home, 'memories/USER.md'), a.profile)
    }
    if (this.env) writeFileSync(join(this.hermes.hermesHome, '.env'), this.env)
    await this.hermes.startGateway(); this.app = await startApp({ bin: this.hermes.bin }); this.live = await this.app.client.socket()
    return this
  }
  async stop() { await this.app?.stop(); await this.hermes?.destroy(); this.model.close() }

  get api() { return this.app.client }
  direct(method: string, params: object) { return this.app.server.hermes.request<any>(method, params as any, 30_000) }
  probe(mode: object) { writeFileSync(join(this.hermes.hermesHome, 'probe.json'), JSON.stringify(mode)) }
  seen(what?: string): any[] { const f = join(this.hermes.hermesHome, 'probe.jsonl'); return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(e => !what || e.what === what) : [] }
  memory(agent: string, file = 'MEMORY.md') { const f = join(homeOf(this.hermes.hermesHome, agent), 'memories', file); return existsSync(f) ? readFileSync(f, 'utf8') : '' }

  async chat(agent = 'default', extra?: object): Promise<string> {
    const c = extra ? (await this.direct('session.create', { profile: agent, source: 'gui', client: { name: 'hermes-workforce' }, request_id: id(), ...extra })).session_id
      : (await this.api.post(`/api/agents/${agent}/conversations`, { requestId: id() })).id
    await this.live.watch(agent, c); return c
  }
  async send(c: string, text: string, agent = 'default'): Promise<() => Promise<unknown>> {
    const ended = () => this.live.in(c).filter(e => e.kind === 'turn.finished').length, before = ended()
    await this.api.post(`/api/agents/${agent}/conversations/${c}/messages`, { requestId: id(), text }); return () => until(() => ended() > before, 40_000)
  }
  async say(c: string, text: string, agent = 'default') { await (await this.send(c, text, agent))() }
  /** Runs a script in a new chat and returns what the tools answered. */
  async run(script: string, steps: ScriptedModel['scripts'][string], agent = 'default'): Promise<string[]> { this.model.scripts[script] = steps; await this.say(await this.chat(agent), `SCRIPT:${script}`, agent); return this.model.results(script) }
  decision(ms = 15_000) { return until(async () => (await this.api.get('/api/decisions')).decisions[0], ms) as Promise<any> }

  /** Hermes's HTTP API as one named agent: the ticket names the agent, not only the address. */
  async http(agent: string, method: string, path: string, body?: object): Promise<{ status: number; body: any }> {
    const child = spawn(this.hermes.bin, ['gateway', 'tickets', '--serve'], { stdio: ['pipe', 'pipe', 'ignore'] })
    try {
      const lines = readline.createInterface({ input: child.stdout! })[Symbol.asyncIterator](), next = async () => JSON.parse((await lines.next()).value)
      const { endpoint } = await next(); child.stdin!.write(JSON.stringify({ id: 1, purpose: 'native-http', profile: agent }) + '\n')
      const { ticket, error } = await next(); if (!ticket) throw new Error(JSON.stringify(error))
      const r = await fetch(endpoint.api_origin + path, { method, headers: { 'x-hermes-gateway-ticket': ticket, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) })
      return { status: r.status, body: await r.json().catch(() => null) }
    } finally { child.kill() }
  }
}
