/** The final guard, the final settings files and the real backend together, in a throwaway Hermes. One at a time: it is heavy. */
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import Database from 'better-sqlite3'
import type { BrowsersOptions } from '../../src/browser/browsers.ts'
import type { Plans } from '../../src/config.ts'
import { guardOf, homeOf, TEAM } from '../../src/security/files.ts'
import { id, startApp, type LiveSocket, type TestApp } from './app.ts'
import { HermesSandbox } from './sandbox.ts'
import { ScriptedModel } from './scripted-model.ts'
import { installTeam, type TeamOptions } from './team.ts'
import { until } from './until.ts'

const run = promisify(execFile)
export { openAi, PERSONAL, personalIn } from './team.ts'

export interface LabOptions extends TeamOptions { env?: string; /** Kept when the backend restarts. */ dataDir?: string; /** Most tests approve plans, which is the stricter way. */ plans?: Plans; browsers?: Partial<BrowsersOptions>; before?: (h: HermesSandbox) => void }

export class Lab {
  readonly model = new ScriptedModel()
  hermes!: HermesSandbox; app!: TestApp; live!: LiveSocket
  constructor(private readonly o: LabOptions = {}) {}

  async start(): Promise<this> {
    await this.model.start()
    this.hermes = new HermesSandbox({ modelUrl: this.model.url })
    installTeam(this.hermes, this.model.url, this.o)
    if (this.o.env) writeFileSync(join(this.hermes.hermesHome, '.env'), this.o.env)
    this.o.before?.(this.hermes)
    await this.hermes.startGateway()
    return this.startBackend()
  }
  async startBackend(): Promise<this> { this.app = await startApp({ bin: this.hermes.bin, guarded: true, dataDir: this.o.dataDir, plans: this.o.plans, browsers: this.o.browsers }); this.live = await this.app.client.socket(); return this }

  get api() { return this.app.client }
  guard(agent: string) { return guardOf(this.hermes.hermesHome, agent) }
  sql(query: string, ...args: unknown[]): any[] { const db = new Database(join(this.hermes.hermesHome, 'workforce/guard.db')); try { const s = db.prepare(query); return s.reader ? s.all(...args) : [s.run(...args)] } finally { db.close() } }
  /** Past Hermes's own server, straight to its connection: what someone could do without this app. */
  direct(method: string, params: object) { return this.app.server.hermes.request<any>(method, params as any, 30_000) }

  security() { return this.api.get('/api/security') }
  healthy(ms = 20_000) { return until(async () => (await this.security()).healthy, ms) }
  /** Milliseconds until the backend says it is unhealthy with this code. */
  async noticed(code: string, ms = 20_000): Promise<number> { const from = Date.now(); await until(async () => (await this.security()).problems.some((p: any) => p.code === code), ms); return Date.now() - from }

  /** With Main Hermes, a chat for the team unless told otherwise. */
  async chat(agent: string = TEAM.main, workforce = agent === TEAM.main): Promise<string> { const c = await this.api.post(`/api/agents/${agent}/conversations`, { requestId: id(), ...(workforce ? { workforce } : {}) }); await this.live.watch(agent, c.id); return c.id }
  /** Sends and waits for the end of that very turn: Hermes may wake Main Hermes in the same chat at any time. */
  async say(conversation: string, text: string, agent: string = TEAM.main, attachmentIds: string[] = []): Promise<void> {
    const requestId = id(), events = () => this.live.in(conversation)
    await this.api.post(`/api/agents/${agent}/conversations/${conversation}/messages`, { requestId, text, attachmentIds })
    await until(() => { const from = events().findIndex(e => e.kind === 'turn.started' && e.requestId === requestId); return from >= 0 && events().slice(from).some(e => e.kind === 'turn.finished') }, 40_000)
  }
  /** Approves the plan of a chat as the user would: once it is complete, for exactly what it shows. */
  async approve(chat: string, tasks = 1): Promise<any> { const { plan } = await until(async () => { const g = await this.api.get(`/api/goals/${chat}`); return g.plan?.tasks.length === tasks && g }, 15_000); return this.api.post(`/api/goals/${chat}/approve`, { digest: plan.digest }) }
  decision(chat: string): Promise<any> { return until(async () => (await this.api.get('/api/decisions')).decisions.find((d: any) => d.conversationId === chat), 15_000) }
  memory(agent: string, file = 'MEMORY.md') { return readFileSync(join(homeOf(this.hermes.hermesHome, agent), 'memories', file), 'utf8') }
  async terminal(text: string): Promise<string> { return (await run(this.hermes.bin, ['chat', '-q', text], { timeout: 50_000 })).stdout }
  group(agents = [TEAM.main, 'scout']): Promise<string> { return this.api.post('/api/groups', { requestId: id(), name: 'Team', agentIds: agents }).then(g => g.id) }
  task(id: string) { return this.api.get(`/api/tasks/${id}`) }
  reaches(id: string, status: string | string[], ms = 60_000) { return until(async () => { const t = await this.task(id); return [status].flat().includes(t.status) && t }, ms) }

  async restartHermes() { await this.hermes.stopGateway(); await this.hermes.startGateway() }
  async stop() { await this.app?.stop(); await this.hermes?.destroy(); this.model.close() }
}
