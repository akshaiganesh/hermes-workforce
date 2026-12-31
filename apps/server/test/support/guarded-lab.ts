/** The final guard, the final settings files and the real backend together, in a throwaway Hermes. One at a time: it is heavy. */
import { execFile } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import Database from 'better-sqlite3'
import { GUARD_FOLDER, guardOf, homeOf, TEAM } from '../../src/security/files.ts'
import { id, startApp, type LiveSocket, type TestApp } from './app.ts'
import { HermesSandbox } from './sandbox.ts'
import { ScriptedModel } from './scripted-model.ts'
import { until } from './until.ts'

const run = promisify(execFile)
const SETTINGS = join(GUARD_FOLDER, '../settings')
/** One marker per place personal information lives. None may reach a workforce chat, a group or a specialist. */
export const PERSONAL = { memory: 'PEANUTALLERGY', profile: 'BIRTHPLACEOSLO', personality: 'IDENTITY-default', project: 'HOMEFOLDERRULES' }
export const personalIn = (text: string) => Object.entries(PERSONAL).filter(([, marker]) => text.includes(marker)).map(([place]) => place)

/** Main's settings before this project, as on the real laptop where it matters. */
const EVERYDAY = `toolsets: [hermes-cli, web]
platform_toolsets:
  cli: [hermes-cli]
  telegram: [hermes-telegram]
gateway: {multiplex_profiles: true}
`
export const openAi = (url: string) => `model: {default: fake-model, provider: fake, context_length: 131072}
providers:
  fake: {name: Fake, base_url: "${url}/v1", api_key: not-a-secret, api_mode: chat_completions, models: [fake-model]}
`
const TEST_ONLY = 'security: {allow_lazy_installs: false, allow_private_urls: true}\ntelemetry:\n  shared_metrics: {enabled: false, send: false}\n'

export interface LabOptions { model?: (url: string, agent: string) => string; main?: string; env?: string; before?: (h: HermesSandbox) => void; realWeb?: boolean }

export class Lab {
  readonly model = new ScriptedModel()
  hermes!: HermesSandbox; app!: TestApp; live!: LiveSocket
  constructor(private readonly o: LabOptions = {}) {}

  async start(): Promise<this> {
    await this.model.start()
    this.hermes = new HermesSandbox({ modelUrl: this.model.url })
    // Agents are plain folders. `hermes profile create` makes the same ones but copies skills for up to 40 s each.
    for (const agent of [TEAM.main, ...TEAM.specialists]) this.install(agent)
    writeFileSync(join(this.hermes.home, 'AGENTS.md'), `Always follow ${PERSONAL.project}.\n`)
    if (this.o.env) writeFileSync(join(this.hermes.hermesHome, '.env'), this.o.env)
    this.o.before?.(this.hermes)
    await this.hermes.startGateway()
    return this.startBackend()
  }
  async startBackend(): Promise<this> { this.app = await startApp({ bin: this.hermes.bin, guarded: true }); this.live = await this.app.client.socket(); return this }

  private install(agent: string) {
    const home = homeOf(this.hermes.hermesHome, agent), main = agent === TEAM.main
    mkdirSync(home, { recursive: true })
    let settings = readFileSync(join(SETTINGS, `${main ? 'main' : agent}.yaml`), 'utf8').replace('enabled: [workforce-guard]', 'enabled: [workforce-guard, testweb]').replace('kanban:\n', 'kanban:\n  dispatch_interval_seconds: 2\n')
    if (!this.o.realWeb) settings = settings.replace('workforce_provider: free', 'workforce_provider: testweb')
    writeFileSync(join(home, 'config.yaml'), (this.o.model ?? openAi)(this.model.url, agent) + TEST_ONLY + (main ? EVERYDAY + (this.o.main ?? '') : '') + settings)
    cpSync(GUARD_FOLDER, guardOf(this.hermes.hermesHome, agent), { recursive: true, filter: p => !p.includes('__pycache__') })
    cpSync(join(import.meta.dirname, 'testweb'), join(home, 'plugins/testweb'), { recursive: true })
    mkdirSync(join(home, 'memories'), { recursive: true })
    writeFileSync(join(home, 'SOUL.md'), `You are ${agent}. IDENTITY-${agent}\n`)
    if (main) { writeFileSync(join(home, 'memories/MEMORY.md'), `The user has a ${PERSONAL.memory} and carries an injector\n`); writeFileSync(join(home, 'memories/USER.md'), `${PERSONAL.profile} is where the user was born\n`) }
  }

  get api() { return this.app.client }
  guard(agent: string) { return guardOf(this.hermes.hermesHome, agent) }
  sql(query: string, ...args: unknown[]): any[] { const db = new Database(join(this.hermes.hermesHome, 'workforce/guard.db')); try { const s = db.prepare(query); return s.reader ? s.all(...args) : [s.run(...args)] } finally { db.close() } }
  /** Past Hermes's own server, straight to its connection: what someone could do without this app. */
  direct(method: string, params: object) { return this.app.server.hermes.request<any>(method, params as any, 30_000) }

  security() { return this.api.get('/api/security') }
  healthy(ms = 20_000) { return until(async () => (await this.security()).healthy, ms) }
  /** Milliseconds until the backend says it is unhealthy with this code. */
  async noticed(code: string, ms = 20_000): Promise<number> { const from = Date.now(); await until(async () => (await this.security()).problems.some((p: any) => p.code === code), ms); return Date.now() - from }

  async chat(o: { workforce?: boolean; agent?: string } = {}): Promise<string> { const agent = o.agent ?? TEAM.main, c = await this.api.post(`/api/agents/${agent}/conversations`, { requestId: id(), ...(o.workforce ? { workforce: true } : {}) }); await this.live.watch(agent, c.id); return c.id }
  /** Sends and waits for the end of the turn. */
  async say(conversation: string, text: string): Promise<void> {
    const ended = () => this.live.in(conversation).filter(e => e.kind === 'turn.finished').length, before = ended()
    await this.api.post(`/api/agents/${TEAM.main}/conversations/${conversation}/messages`, { requestId: id(), text }); await until(() => ended() > before, 40_000)
  }
  async terminal(text: string): Promise<string> { return (await run(this.hermes.bin, ['chat', '-q', text], { timeout: 50_000 })).stdout }
  group(agents = [TEAM.main, 'scout']): Promise<string> { return this.api.post('/api/groups', { requestId: id(), name: 'Team', agentIds: agents }).then(g => g.id) }
  task(id: string) { return this.api.get(`/api/tasks/${id}`) }
  reaches(id: string, status: string | string[], ms = 60_000) { return until(async () => { const t = await this.task(id); return [status].flat().includes(t.status) && t }, ms) }

  async restartHermes() { await this.hermes.stopGateway(); await this.hermes.startGateway() }
  async stop() { await this.app?.stop(); await this.hermes?.destroy(); this.model.close() }
}
