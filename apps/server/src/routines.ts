/** Routines: work an agent does on a schedule, also when nobody is there. Hermes keeps and runs them as scheduled jobs; this makes them, shows them and stops them.
 *  Only routines made here are shown: the user's other scheduled jobs are private and stay as they are. */
import { EventEmitter } from 'node:events'
import type { Routine, RoutineChange, RoutineInput, RoutineRun } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'
import { TEAM } from './security/files.ts'
import type { SecurityMonitor } from './security/monitor.ts'
import { toolsets } from './team.ts'
import { ms } from './translate.ts'

const JOBS = '/api/cron/jobs'
const LOOK_MS = 30_000
/** Browsers still report some time zones by their old names, which Hermes does not know. */
const RENAMED: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires', 'America/Catamarca': 'America/Argentina/Catamarca', 'America/Coral_Harbour': 'America/Atikokan', 'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk', 'America/Indianapolis': 'America/Indiana/Indianapolis', 'America/Jujuy': 'America/Argentina/Jujuy', 'America/Louisville': 'America/Kentucky/Louisville', 'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Atlantic/Faeroe': 'Atlantic/Faroe', 'Europe/Kiev': 'Europe/Kyiv', 'Pacific/Enderbury': 'Pacific/Kanton', 'Pacific/Ponape': 'Pacific/Pohnpei', 'Pacific/Truk': 'Pacific/Chuuk',
}
const zone = (name: string) => RENAMED[name] ?? name
const time = (value: unknown) => typeof value === 'string' ? Date.parse(value) || null : ms(value as number | null)

export class Routines extends EventEmitter<{ changed: [] }> {
  private timer: NodeJS.Timeout | undefined
  private looking: Promise<unknown> | undefined
  private last = ''
  constructor(private readonly hermes: HermesConnection, private readonly activity: ActivityLog, private readonly security: SecurityMonitor, private readonly teamTools: () => Promise<string[]>) { super() }
  start() { this.timer = setInterval(() => void this.look(), LOOK_MS).unref() }
  stop() { clearInterval(this.timer) }

  async list(): Promise<Routine[]> {
    const mine = this.security.records.routines(); if (!mine.length) return []
    const jobs = new Map((await Promise.all([...new Set(mine.map(r => r.agentId))].map(a => this.hermes.http<any[]>('GET', `${JOBS}?profile=${encodeURIComponent(a)}`, undefined, a)))).flat().map(j => [j.id as string, j]))
    return mine.flatMap(r => { const job = jobs.get(r.id); return job ? [this.toRoutine(job, r.agentId)] : [] })
  }
  /** On hold first, so that it cannot run before the guard knows it. The same request again gives the same routine. */
  async create({ requestId, agentId, name, prompt, schedule, timezone }: RoutineInput & { requestId: string }): Promise<Routine> {
    await this.security.require(); if (agentId !== TEAM.main) this.security.requireAgents([agentId], 'specialists')
    const job = await this.hermes.http<any>('POST', `${JOBS}/paused/${requestId}?profile=${encodeURIComponent(agentId)}`, {
      paused: true, paused_reason: 'being made', name, prompt, schedule, deliver: 'local', catch_up: false, ...(timezone ? { timezone: zone(timezone) } : {}), enabled_toolsets: await this.toolsOf(agentId),
    }, agentId)
    const known = this.security.records.routines().some(r => r.id === job.id); this.security.records.addRoutine(job.id, agentId)
    if (!known) this.activity.add({ key: `routine:made:${job.id}`, kind: 'routine.created', text: `Routine made: ${name}`, agentId })
    return this.act(job.id, 'resume')
  }
  async change(id: string, { name, prompt, schedule, timezone }: RoutineChange): Promise<Routine> {
    const updates = Object.fromEntries(Object.entries({ name, prompt, schedule, timezone: timezone && zone(timezone) }).filter(([, v]) => v !== undefined))
    return this.at(id, async (path, agentId) => this.toRoutine(await this.hermes.http<any>('PUT', path(), { updates }, agentId), agentId))
  }
  pause(id: string) { return this.act(id, 'pause') }
  async resume(id: string) { await this.security.require(); return this.act(id, 'resume') }
  /** Hermes answers when the run has ended, which can take long, so nobody waits for it here. */
  async runNow(id: string): Promise<void> {
    await this.security.require()
    await this.at(id, async (path, agentId) => { void this.hermes.http('POST', path('/trigger'), undefined, agentId).catch(() => {}).finally(() => void this.look()) })
  }
  async remove(id: string): Promise<void> {
    await this.at(id, async (path, agentId) => { await this.hermes.http('POST', path('/cancel'), undefined, agentId).catch(() => {}); await this.hermes.http('DELETE', path(), undefined, agentId) }).catch(error => { if (!(error instanceof AppError && error.status === 404)) throw error })
    this.security.records.dropRoutine(id); this.emit('changed')
  }
  async runs(id: string): Promise<RoutineRun[]> {
    return this.at(id, async (path, agentId) => (await this.hermes.http<any>('GET', `${path('/runs')}&limit=20`, undefined, agentId)).runs.map((r: any): RoutineRun => ({
      id: String(r.id), startedAt: time(r.started_at), endedAt: time(r.ended_at), running: !!r.is_active && !!r.scheduler_owned, status: r.execution_outcome?.status ?? null,
      conversationId: String(r.id).startsWith('cron_output:') ? null : String(r.id), text: String(r.id).startsWith('cron_output:') ? String(r.preview ?? '').slice(0, 500) : '', // Hermes's preview of a chat is its own instruction to the agent
    })))
  }
  /** Part of the big stop. New runs do not get past the guard until the user resumes. */
  async stopAll(): Promise<void> {
    await Promise.allSettled(this.security.records.routines().map(r => this.at(r.id, (path, agentId) => this.hermes.http('POST', path('/cancel'), undefined, agentId))))
  }
  /** With the agent its jobs are gone too. */
  forget(agentId: string) { for (const r of this.security.records.routines()) if (r.agentId === agentId) this.security.records.dropRoutine(r.id) }

  /** Notes finished runs in the activity log and tells the browsers about changes. */
  look(): Promise<unknown> { return this.looking ??= this.lookNow().catch(() => {}).finally(() => { this.looking = undefined }) }
  private async lookNow() {
    await this.keepTools(); const all = await this.list(), now = JSON.stringify(all)
    for (const r of all) if (r.lastRunAt) this.activity.add({ key: `routine:ran:${r.id}:${r.lastRunAt}`, at: r.lastRunAt, kind: r.problem ? 'routine.failed' : 'routine.finished', text: r.problem ? `Routine did not work: ${r.name}. ${r.problem}` : `Routine finished: ${r.name}`, agentId: r.agentId })
    if (now !== this.last) { this.last = now; this.emit('changed') }
  }

  /** Hermes gives a scheduled run every tool unless the job names them: an agent's own settings count only for its chats. */
  private async toolsOf(agentId: string): Promise<string[]> {
    if (agentId === TEAM.main) return this.teamTools()
    const m = this.security.members().find(x => x.id === agentId); return m ? toolsets(m) : ['workforce']
  }
  /** After an agent's permissions changed, or somebody else changed the job. */
  private async keepTools() {
    const mine = this.security.records.routines().filter(r => r.agentId !== TEAM.main)
    for (const a of new Set(mine.map(r => r.agentId))) {
      const want = await this.toolsOf(a), jobs = await this.hermes.http<any[]>('GET', `${JOBS}?profile=${encodeURIComponent(a)}`, undefined, a)
      for (const j of jobs) if (mine.some(r => r.id === j.id) && JSON.stringify(j.enabled_toolsets) !== JSON.stringify(want)) await this.at(j.id, (path, agentId) => this.hermes.http('PUT', path(), { updates: { enabled_toolsets: want } }, agentId))
    }
  }

  private act(id: string, what: 'pause' | 'resume') { return this.at(id, async (path, agentId) => this.toRoutine(await this.hermes.http<any>('POST', path(`/${what}`), undefined, agentId), agentId)) }
  private async at<T>(id: string, work: (path: (rest?: string) => string, agentId: string) => Promise<T>): Promise<T> {
    const mine = this.security.records.routines().find(r => r.id === id); if (!mine) throw new AppError('routine_not_found', 404, 'That routine does not exist.')
    const answer = await work((rest = '') => `${JOBS}/${encodeURIComponent(id)}${rest}?profile=${encodeURIComponent(mine.agentId)}`, mine.agentId)
    this.emit('changed'); return answer
  }
  private toRoutine(j: any, agentId: string): Routine {
    const failed = j.last_status && !['ok', 'success', 'completed'].includes(j.last_status)
    return {
      id: j.id, agentId, name: j.name || 'Routine', prompt: j.prompt ?? '', schedule: j.schedule?.expr ?? j.schedule_display ?? '', says: j.schedule_display ?? j.schedule?.display ?? '', timezone: j.timezone ?? null,
      on: j.enabled !== false && j.state !== 'paused', running: j.state === 'running', nextRunAt: j.enabled === false ? null : time(j.next_run_at), lastRunAt: time(j.last_run_at), problem: failed ? String(j.last_error || 'It ended with an error.').slice(0, 300) : null,
    }
  }
}
