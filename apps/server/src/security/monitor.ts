/** Decides whether the guard can be relied on right now. Workforce work is refused unless a fresh check passes.
 *
 *  Limit: Main Hermes has a terminal running as the same user as this app, so an agent that studies this code could forge
 *  every answer. This notices accidents, careless changes and ordinary tampering. See docs/SYSTEM-DESIGN.md. */
import { createHash, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import type { SecurityProblem, SecurityState } from '@workforce/protocol'
import type { Db } from '../db.ts'
import type { GuardNotes } from '../decisions.ts'
import { AppError } from '../errors.ts'
import type { HermesConnection } from '../hermes/connection.ts'
import { TESTED_HERMES } from '../hermes/version.ts'
import { GUARD, GUARD_FOLDER, gatewayStarted, guardDigest, guardOf, lastTouched, signature, TEAM } from './files.ts'
import { Records, type Member, type NewMember, type WorkforceChat } from './records.ts'

/** What groups, tasks and chats need from the security layer. */
export interface Security extends GuardNotes {
  /** This Hermes has, or once had, the guard. Only then is there a workforce, and only then are Main Hermes's chats here limited. */
  guarded(): boolean
  /** The specialists: the first three and those the user made, switched off or not. Empty without the guard. */
  members(): Member[]
  /** Throws unless a check made just now passes. */
  require(): Promise<void>
  /** Throws when one of these agents is not covered by the guard, or is switched off. */
  requireAgents(ids: string[], kind?: 'team' | 'specialists'): void
  isWorkforceChat(id: string): boolean
  /** Before anything is sent to a chat or approved in it. Ordinary chats always pass. */
  requireChat(id: string): Promise<void>
  addChat(agentId: string, id: string, about?: { goal?: string; groupId?: string; botChat?: boolean }): void
  chat(id: string): WorkforceChat | undefined
  goals(page: { limit: number; before?: number }): WorkforceChat[]
  nameGoal(id: string, goal: string): void
  authorise(task: Exact): void
  /** Takes an approval back. */
  withdraw(taskId: string): void
  isAuthorised(task: Exact): boolean
  /** May it start without the user? Null: not known yet. */
  selfStart(taskId: string): boolean | null
  /** What the guard noticed about a task, and what its specialist was given from memory. */
  note(taskId: string): string | null
  received(taskId: string): { source: string; text: string }[]
  accepted(taskId: string): boolean
  run(id: number): { cpuSeconds: number | null; memoryMb: number | null } | undefined
}

/** Exactly what a specialist will be asked. */
export interface Exact { id: string; title: string; body: string; assigneeId: string | null }

export const fingerprint = (title: string, body: string, assignee: string | null) => createHash('sha256').update([title, body, assignee ?? ''].join('\0')).digest('hex')
const say = (code: string, message: string, agentId: string | null = null): SecurityProblem => ({ code, message, agentId })

export class SecurityMonitor extends EventEmitter<{ changed: [SecurityState]; logged: [Parameters<ConstructorParameters<typeof Records>[1] & {}>[0]] }> implements Security {
  state: SecurityState = { healthy: false, checkedAt: null, problems: [say('not_checked', 'The guard has not been checked yet.')], installed: false, stoppedAt: null }
  readonly records: Records
  readonly shipped = guardDigest(GUARD_FOLDER)
  private running: Promise<SecurityState> | undefined
  private timers: NodeJS.Timeout[] = []
  private seen = ''
  private stopped = false
  /** A worker ran without the guard. Holds until Hermes restarts. */
  private unguarded: { instance: string | undefined; problem: SecurityProblem } | undefined
  private readonly o: { everyMs: number; watchMs: number; answerMs: number }

  constructor(private readonly hermes: HermesConnection, db: Db, options: { everyMs?: number; watchMs?: number; answerMs?: number } = {}) {
    super()
    this.o = { everyMs: 5000, watchMs: 1000, answerMs: 5000, ...options }
    this.records = new Records(db, entry => this.emit('logged', entry))
    this.state.installed = this.records.everGuarded(); this.state.stoppedAt = this.records.stoppedAt()
    hermes.on('state', () => void this.check())
  }
  start() {
    void this.check()
    this.timers = [setInterval(() => void this.check(), this.o.everyMs), setInterval(() => { if (this.hermes.home && signature(this.hermes.home, this.everyone()) !== this.seen) void this.check() }, this.o.watchMs)]
    for (const t of this.timers) t.unref()
  }
  /** Ends the lease at once, so the guard stops workforce work while this app is not running. */
  stop() { this.stopped = true; this.state = { ...this.state, healthy: false, checkedAt: Date.now(), problems: [say('stopped', 'This app is stopping.')] }; this.timers.forEach(clearInterval); this.timers = []; this.records.revoke(); this.records.close() }

  /** Callers during a check share it. */
  check(): Promise<SecurityState> { return this.stopped ? Promise.resolve(this.state) : this.running ??= this.runCheck().finally(() => { this.running = undefined }) }

  private async runCheck(): Promise<SecurityState> {
    const problems = await this.problems().catch(error => [say('check_failed', `The check itself failed (${(error as Error).message}).`)])
    if (this.stopped) return this.state // the databases are closed
    const stoppedAt = this.records.stoppedAt() // read last: the user may have pressed stop during the check
    if (stoppedAt !== null) problems.unshift(say('stopped_by_user', 'You stopped the workforce. Resume it to go on.'))
    if (!problems.length) {
      try { this.records.renew(this.shipped!) } catch (error) { problems.push(say('records_missing', `The guard's records cannot be written (${(error as Error).message}).`)) }
    }
    if (problems.length) this.records.revoke()
    const before = this.state, same = before.checkedAt !== null && JSON.stringify(before.problems) === JSON.stringify(problems)
    this.state = { healthy: !problems.length, checkedAt: Date.now(), problems, installed: this.guarded(), stoppedAt }
    if (!same) {
      if (before.healthy && stoppedAt === null) this.records.incident(`The workforce was paused: ${problems[0]?.message}`)
      this.emit('changed', this.state)
    }
    return this.state
  }

  private async problems(): Promise<SecurityProblem[]> {
    const { home } = this.hermes
    if (!this.hermes.connected || !home) return [say('hermes_disconnected', 'Hermes is not connected.')]
    if (!this.shipped) return [say('guard_missing', "This app's own copy of the guard cannot be read.")]
    const found: SecurityProblem[] = []
    this.seen = signature(home, this.everyone())
    if (this.hermes.codeSha !== TESTED_HERMES) found.push(say('hermes_untested', 'Hermes was updated after the guard was tested with it.'))
    const started = gatewayStarted(home)
    const records = this.records.open(home), members = new Map(this.records.team().map(m => [m.id, m])) // first: it puts the shared team list right
    for (const agent of this.everyone()) {
      const folder = guardOf(home, agent), digest = guardDigest(folder)
      if (digest === null) found.push(say('guard_missing', 'The guard is not installed.', agent))
      else if (digest !== this.shipped) found.push(say('guard_changed', "The guard's files are not the ones this app ships.", agent))
      else if (started === null || lastTouched(folder) > Math.max(started, members.get(agent)?.touched ?? 0)) found.push(say('restart_needed', 'The guard was changed or moved after Hermes started. Restart Hermes.', agent))
    }
    found.push(...await this.ask())
    if (records) found.push(say('records_missing', records))
    if (this.unguarded && this.unguarded.instance === this.hermes.instanceId) found.push(this.unguarded.problem)
    return found
  }

  /** Asks the running guard, with a number it cannot have answered before. */
  private async ask(): Promise<SecurityProblem[]> {
    const nonce = randomUUID(); let timer: NodeJS.Timeout | undefined
    try {
      const answer = await Promise.race([this.hermes.http<any>('GET', `/api/plugins/${GUARD}/health?nonce=${nonce}`), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no answer in time')), this.o.answerMs) })])
      if (answer?.nonce !== nonce) return [say('guard_not_answering', 'The guard gave an answer that does not belong to the question.')]
      if (answer.code !== this.shipped) return [say('guard_outdated', 'Hermes is running different guard code. Restart Hermes.')]
      const other = this.records.loadedOther(Number(answer.pid), Number(answer.started), this.shipped!)
      if (other) return [say('guard_outdated', 'Hermes loaded different guard code for this agent. Restart Hermes.', other)]
      return this.everyone().flatMap(agent => { const list = answer.agents?.[agent]; return Array.isArray(list) ? list.map((p: unknown) => say('unsafe_settings', String(p), agent)) : [say('unsafe_settings', 'The guard did not report on this agent.', agent)] })
    } catch (error) { return [say('guard_not_answering', `The guard is not answering inside Hermes (${(error as Error).message}).`)] } finally { clearTimeout(timer) }
  }

  guarded(): boolean { const { home } = this.hermes; return this.records.everGuarded() || !!home && (existsSync(guardOf(home, TEAM.main)) || existsSync(join(home, 'workforce/guard.db'))) }

  /** The user's own stop. It is written down first, so it also holds if this app stops right after. */
  async pause(deviceId: string | null) { this.records.setStopped(deviceId); this.records.revoke(); await this.running; return this.check() }
  /** Allows new work after a fresh check. Work that was stopped stays stopped. */
  async resume() { this.records.clearStopped(); await this.running; return this.check() }

  async require(): Promise<void> {
    const state = await this.check() // never an earlier answer: the guard may have stopped since
    if (!state.healthy) throw new AppError('guard_unhealthy', 503, `The workforce is paused for safety. ${state.problems[0]!.agentId ? state.problems[0]!.agentId + ': ' : ''}${state.problems[0]!.message}`)
  }
  requireAgents(ids: string[], kind: 'team' | 'specialists' = 'team') {
    const members = this.records.team(), able = [...kind === 'team' ? [TEAM.main] : [], ...members.map(m => m.id)], other = ids.find(id => !able.includes(id)), off = members.find(m => !m.active && ids.includes(m.id))
    if (other !== undefined) throw new AppError('agent_not_guarded', 409, `"${other}" cannot take part: only ${able.join(', ')} are covered by the guard here.`)
    if (off) throw new AppError('agent_disabled', 409, `"${off.id}" is switched off. Switch it on first.`)
  }
  private everyone() { return [TEAM.main, ...this.records.team().map(m => m.id)] }
  members() { return this.guarded() ? this.records.team() : [] }
  /** The time its guard was put in place is kept: a later change counts as tampering until Hermes restarts. */
  setMember(member: NewMember) { this.records.setMember(member, TEAM.specialists.includes(member.id) || this.records.team().some(m => m.id === member.id) ? null : lastTouched(guardOf(this.hermes.home!, member.id))) }
  dropMember(id: string) { this.records.dropMember(id) }
  /** Runs `work` at a moment when no check is reading the files and the list, so that it never sees half of a change. */
  async between<T>(work: () => T): Promise<T> { while (this.running) await this.running; return work() }
  isWorkforceChat(id: string) { return this.records.isChat(id) }
  async requireChat(id: string) {
    const chat = this.records.chat(id)
    if (chat === 'closed') throw new AppError('chat_closed', 409, "This workforce chat was closed because the guard's records were reset. Start a new one.")
    if (chat) await this.require()
  }
  selfStart(taskId: string) { return this.records.selfStart(taskId) }
  addChat(agentId: string, id: string, about?: { goal?: string; groupId?: string; botChat?: boolean }) { this.records.addChat(agentId, id, about) }
  chat(id: string) { return this.records.workforceChat(id) }
  goals(page: { limit: number; before?: number }) { return this.records.goals(page) }
  nameGoal(id: string, goal: string) { this.records.nameGoal(id, goal) }
  isAuthorised(task: Exact) { return this.records.isAuthorised(task.id, fingerprint(task.title, task.body, task.assigneeId)) }
  note(taskId: string) { return this.records.note(taskId) }
  received(taskId: string) { return this.records.received(taskId) }
  asked(ref: string) { return this.records.asked(ref) }
  outcome(conversationId: string, command: string, since: number) { return this.records.outcome(conversationId, command, since) }
  withdraw(taskId: string) { this.records.withdraw(taskId) }
  authorise(task: Exact) { this.records.authorise(task.id, fingerprint(task.title, task.body, task.assigneeId)) }
  accepted(taskId: string) { return this.records.accepted(taskId) }
  run(id: number) { return this.records.run(id) }
  audit(page: { limit: number; before?: number; decision?: string; taskId?: string }) { return this.records.audit(page) }

  async workerUnguarded(agentId: string, taskId: string) {
    const problem = say('worker_unguarded', 'A worker started without the guard. Restart Hermes after checking why.', agentId)
    this.unguarded = { instance: this.hermes.instanceId, problem }
    this.records.incident(problem.message, { agentId, taskId })
    await this.running // a check under way may have missed this
    return this.check()
  }
}
