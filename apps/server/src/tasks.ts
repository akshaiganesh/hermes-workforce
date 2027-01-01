/** Tasks: Hermes's board. Hermes hands them to workers; this only creates, reads and stops them for the user. */
import { EventEmitter } from 'node:events'
import type WebSocket from 'ws'
import type { Task, TaskDetail, TaskResult, TaskState } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import type { Agents } from './agents.ts'
import { Cursors } from './cursors.ts'
import type { Db } from './db.ts'
import type { Plans } from './config.ts'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'
import { TEAM } from './security/files.ts'
import { fingerprint, type Exact, type Security } from './security/monitor.ts'
import { ms } from './translate.ts'

const BOARD = '/api/plugins/kanban'
const FEED = 'tasks'
const FRESH_MS = 2000
const GUARD_LOOKS_MS = 5000
export const STOPPED_BY_YOU = 'Stopped by you'
const WORDS: Record<string, string> = {
  created: 'Task created', claimed: 'Task started', completed: 'Task finished', blocked: 'Task stopped', unblocked: 'Task ready again', assigned: 'Task assigned',
  commented: 'New comment', crashed: 'Worker crashed', timed_out: 'Task ran out of time', gave_up: 'Hermes gave up on the task', archived: 'Task archived',
}

const exact = (t: any): Exact => ({ id: t.id, title: t.title, body: t.body ?? '', assigneeId: t.assignee || null })
const digestOf = (t: any) => { const e = exact(t); return fingerprint(e.title, e.body, e.assigneeId) }
const rowsOf = (value: unknown, fields: string[]): any[] => Array.isArray(value) ? value.filter(v => v && typeof v === 'object' && fields.every(f => typeof v[f] === 'string')) : []
/** The newest finished attempt. The guard checked its shape, but a result from before the guard can hold anything. */
function toResult(d: any, outcome: (name: string) => string | null): TaskResult | null {
  const run = d.runs.findLast((r: any) => r.outcome === 'completed'), summary = run?.summary ?? d.task.result
  if (d.task.status !== 'done' || summary == null) return null
  const m = run?.metadata ?? {}
  return {
    summary: String(summary), problems: Array.isArray(m.problems) ? m.problems.filter((p: unknown) => typeof p === 'string') : [],
    leads: rowsOf(m.leads, ['name', 'url', 'evidence']).map(({ name, url, evidence }) => ({ name, url, evidence })), decisions: rowsOf(m.decisions, ['name', 'verdict', 'reason']).map(({ name, verdict, reason }) => ({ name, verdict, reason })),
    drafts: rowsOf(m.drafts, ['name', 'text']).map(({ name, text }) => ({ name, text, outcome: outcome(name) })), findings: rowsOf(m.findings, ['title', 'text', 'source']).map(({ title, text, source }) => ({ title, text, source })),
  }
}

export class Tasks extends EventEmitter<{ changed: [string[]]; events: [{ kind: string; task_id: string }[]] }> {
  private readonly cursors: Cursors
  private feed: WebSocket | undefined
  private timer: NodeJS.Timeout | undefined
  private stopped = false
  private readonly read = new Map<boolean, { at: number; rows: Promise<any[]> }>()
  /** Set by the memory module: what came of a draft. */
  outcomeOf: (taskId: string, draft: string) => string | null = () => null

  constructor(private readonly hermes: HermesConnection, private readonly agents: Agents, private readonly activity: ActivityLog, db: Db, private readonly security: Security, private readonly plans: Plans = 'ask') {
    super()
    this.cursors = new Cursors(db)
    hermes.on('state', state => { if (state === 'connected') void this.listen(); else this.feed?.terminate() })
  }
  stop() { this.stopped = true; clearTimeout(this.timer); this.feed?.terminate() }

  /** Hermes answers with the whole board, so one answer serves every question of the same moment. */
  rows(archived = false): Promise<any[]> {
    const known = this.read.get(archived)
    if (known && Date.now() - known.at < FRESH_MS) return known.rows
    const rows = this.hermes.http<any>('GET', `${BOARD}/board${archived ? '?include_archived=true' : ''}`).then(b => b.columns.flatMap((c: any) => c.tasks))
    this.read.set(archived, { at: Date.now(), rows }); rows.catch(() => this.read.delete(archived))
    return rows
  }
  /** For a decision, where an answer from a moment ago is not good enough. */
  fresh(): Promise<any[]> { this.read.clear(); return this.rows() }
  /** Something about these tasks is different now: ask again, and tell the browsers. */
  changed(ids: string[]) { this.read.clear(); this.emit('changed', ids) }

  async list({ status, limit, archived }: { status?: string; limit: number; archived?: boolean }): Promise<Task[]> {
    const tasks = (await this.rows(archived)).filter(t => archived ? t.status === 'archived' : !status || t.status === status).map(t => this.toTask(t))
    return tasks.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, limit)
  }

  toTask(t: any): Task {
    const { state, blockReason, needsYou } = this.stateOf(t)
    return {
      id: t.id, title: t.title, body: t.body ?? '', status: t.status, state, needsYou, blockReason, assigneeId: t.assignee || null, createdBy: t.created_by || null, conversationId: t.session_id || null, priority: t.priority ?? 0,
      summary: t.latest_summary ?? null, createdAt: ms(t.created_at), startedAt: ms(t.started_at), completedAt: ms(t.completed_at),
    }
  }
  /** Written in one of our chats, on hold, and nobody has released this exact text yet. */
  private unreleased(t: any): boolean { return t.status === 'triage' && !t.block_recurrences && !!t.session_id && this.security.isWorkforceChat(t.session_id) && this.security.members().some(m => m.id === t.assignee) && !this.security.isAuthorised(exact(t)) }
  /** It starts by itself: now, or once the guard has looked at it, which takes a moment. */
  private startsItself(t: any): boolean { if (this.plans !== 'auto') return false; const may = this.security.selfStart(t.id); return may ?? Date.now() - (ms(t.created_at) ?? 0) < GUARD_LOOKS_MS }
  waitsForPlan(t: any): boolean { return this.unreleased(t) && !this.startsItself(t) }
  /** What Main Hermes wrote and nobody has to approve. `soon`: there is more that the guard has not looked at yet. */
  async newWork(): Promise<{ ready: Exact[]; soon: boolean }> {
    if (this.plans !== 'auto') return { ready: [], soon: false }
    const on = new Set(this.security.members().filter(m => m.active).map(m => m.id)), rows = (await this.fresh()).filter(t => on.has(t.assignee) && this.unreleased(t) && this.startsItself(t))
    return { ready: rows.filter(t => this.security.selfStart(t.id)).map(exact), soon: rows.some(t => this.security.selfStart(t.id) === null) }
  }

  private stateOf(t: any): { state: TaskState; blockReason: string | null; needsYou: boolean } {
    const is = (state: TaskState, blockReason: string | null = null, needsYou = false) => ({ state, blockReason, needsYou })
    switch (t.status) {
      case 'archived': case 'done': case 'running': return is(t.status)
      case 'todo': case 'scheduled': return is('waiting')
      case 'ready': return is(t.assignee ? 'ready' : 'held')
      case 'triage': return t.block_recurrences ? is('needs_you', t.latest_summary ?? 'It got stuck several times.', true) : this.waitsForPlan(t) ? is('approval', null, true) : is(this.security.isAuthorised(exact(t)) || this.unreleased(t) ? 'waiting' : 'held')
      default: {
        const why: string | null = t.latest_summary || null
        if (why?.startsWith('Stopped')) return is('stopped', why, !why.startsWith(STOPPED_BY_YOU))
        return !t.block_kind && t.last_failure_error ? is('failed', t.last_failure_error, true) : is('needs_you', why, true)
      }
    }
  }

  async get(id: string): Promise<TaskDetail> {
    const d = await this.at('GET', id), links = new Map<string, any>((d.link_tasks ?? []).map((l: any) => [l.id, l]))
    const link = (x: string) => ({ id: x, title: links.get(x)?.title ?? x, status: links.get(x)?.status ?? '' })
    const blocked = d.task.status === 'blocked' || d.task.status === 'triage' ? d.runs.findLast((r: any) => r.outcome === 'blocked')?.summary : undefined // whole, where the board shows the start
    return {
      ...this.toTask({ ...d.task, latest_summary: blocked ?? d.task.latest_summary }), digest: digestOf(d.task), result: toResult(d, name => this.outcomeOf(id, name)), resultChecked: this.checked(d.task),
      parents: d.links.parents.map(link), children: d.links.children.map(link), note: this.security.note(id), memoryUsed: this.security.received(id),
      comments: d.comments.map((c: any) => ({ author: c.author ?? '', text: c.body, at: ms(c.created_at) })),
      // Without the steps Hermes takes to run a worker, such as its heartbeats.
      events: d.events.filter((e: any) => WORDS[e.kind]).map((e: any) => ({ id: e.id, kind: e.kind, text: [WORDS[e.kind], e.payload?.reason ?? e.payload?.error].filter(x => typeof x === 'string' && x).join(': '), at: ms(e.created_at) })),
      runs: d.runs.map((r: any) => ({ id: r.id, agentId: r.profile ?? null, status: r.status, outcome: r.outcome ?? null, error: r.error ?? null, startedAt: ms(r.started_at), endedAt: ms(r.ended_at), cpuSeconds: this.security.run(r.id)?.cpuSeconds ?? null, memoryMb: this.security.run(r.id)?.memoryMb ?? null })),
    }
  }

  /** The guard records its answer a moment after Hermes marks the task done, so just then it is not known. */
  private checked(task: any): boolean | null {
    if (task.status !== 'done') return null
    return this.security.accepted(task.id) || (Date.now() - (ms(task.completed_at) ?? 0) > 5000 ? false : null)
  }

  async create(requestId: string, task: { title: string; body?: string; assigneeId?: string; parentIds?: string[]; maxMinutes?: number }): Promise<Task> {
    if (task.assigneeId) { await this.agents.require(task.assigneeId); this.security.requireAgents([task.assigneeId], 'specialists') }
    await this.security.require()
    // Named only after it is authorised, so Hermes cannot start it in between.
    const created = await this.hermes.http<any>('POST', `${BOARD}/tasks`, {
      title: task.title.trim(), body: task.body ?? null, assignee: null, parents: task.parentIds ?? [], idempotency_key: requestId,
      ...(task.maxMinutes ? { max_runtime_seconds: task.maxMinutes * 60 } : {}),
    })
    if (task.assigneeId && !created.task.assignee) return this.edit(created.task.id, { assigneeId: task.assigneeId })
    this.changed([created.task.id])
    return this.toTask(created.task)
  }

  async edit(id: string, { digest, ...change }: { title?: string; body?: string; assigneeId?: string; digest?: string }): Promise<Task> {
    change.title = change.title?.trim() // as Hermes stores it
    if (change.assigneeId) { await this.agents.require(change.assigneeId); this.security.requireAgents([change.assigneeId], 'specialists') }
    await this.security.require()
    const { task } = await this.at('GET', id), now = exact(task)
    if (['running', 'done', 'archived'].includes(task.status)) throw new AppError('task_busy', 409, task.status === 'running' ? 'Stop the task before changing it.' : 'A finished task cannot be changed. Create a follow-up instead.')
    // Saving also approves the parts that were not changed, so they must be the ones on screen.
    if (digest !== undefined && digestOf(task) !== digest) throw new AppError('task_changed', 409, 'The task is not the one you were shown. Look at it again.')
    // A task from a chat is approved as part of its plan, never by editing it.
    if (!(task.status === 'triage' && this.security.isWorkforceChat(task.session_id ?? ''))) this.security.authorise({ id, title: change.title ?? now.title, body: change.body ?? now.body, assigneeId: change.assigneeId ?? now.assigneeId })
    return this.patch(id, { title: change.title, body: change.body, assignee: change.assigneeId })
  }
  /** Ends the worker and parks the task, so Hermes does not hand it out again until it is started. Hermes cannot park a task that still
   *  waits for others: that one goes back on hold, without its approval. */
  async stopTask(id: string, reason?: string): Promise<Task> {
    const { task } = await this.at('GET', id)
    if (['triage', 'todo', 'scheduled'].includes(task.status)) {
      this.security.withdraw(id)
      if (task.status !== 'triage') return this.patch(id, { status: 'triage' })
      this.changed([id]); return this.toTask(task)
    }
    return this.patch(id, { status: 'blocked', block_reason: reason ? reason.startsWith('Stopped') ? reason : `${STOPPED_BY_YOU}: ${reason}` : STOPPED_BY_YOU })
  }
  /** Starting a task is the user's approval of its text, so the text must be the one that was shown. */
  async startTask(id: string, digest: string): Promise<Task> {
    await this.security.require()
    const { task } = await this.at('GET', id)
    if (this.waitsForPlan(task)) throw new AppError('plan_not_approved', 409, 'This task is part of a plan. Approve the plan to start it.')
    if (digestOf(task) !== digest) throw new AppError('task_changed', 409, 'The task is not the one you were shown. Look at it again.')
    if (task.assignee) this.security.requireAgents([task.assignee], 'specialists')
    this.security.authorise(exact(task))
    return this.patch(id, { status: 'ready' })
  }
  archive(id: string): Promise<Task> { return this.patch(id, { status: 'archived' }) }

  /** For the security layer: board rows as Hermes stores them, and letting a held task go. */
  async cards(statuses: string[]): Promise<{ id: string; assignee: string | null; status: string }[]> { return (await this.fresh()).filter(t => statuses.includes(t.status)) }
  raw(id: string): Promise<{ task: any; links: { parents: string[] }; runs: any[] }> { return this.at('GET', id) }
  /** Approved or about to start by itself, but not begun. */
  async notBegun(): Promise<{ id: string; assignee: string | null; status: string }[]> { return (await this.fresh()).filter(t => ['todo', 'scheduled'].includes(t.status) || t.status === 'triage' && (this.security.isAuthorised(exact(t)) || this.unreleased(t) && this.startsItself(t))) }
  async approvedOnHold(): Promise<any[]> { return (await this.fresh()).filter(t => t.status === 'triage' && !t.block_recurrences && t.session_id && this.security.isWorkforceChat(t.session_id) && this.security.isAuthorised(exact(t))) }
  /** A task with inputs goes to `todo`: Hermes starts it when they are done. */
  async release({ id }: { id: string }): Promise<void> { await this.patch(id, { status: (await this.raw(id)).links.parents.length ? 'todo' : 'ready' }) }
  /** Hermes looks at its board every few seconds; this is the nudge its own app gives after a change. It keeps all of Hermes's limits. Without it the work starts a little later. */
  async startNow(): Promise<void> {
    for (let n = 0; n < 4; n++) {
      const r = await this.hermes.http<any>('POST', `${BOARD}/dispatch`).catch(() => null)
      if (!r?.skipped_locked) return
      await new Promise(go => setTimeout(go, 500)) // Hermes was looking at that very moment, perhaps just before this task was ready
    }
  }
  private async patch(id: string, change: object): Promise<Task> { const { task } = await this.at('PATCH', id, '', change); this.changed([id]); return this.toTask(task) }
  async comment(id: string, text: string): Promise<void> { await this.security.require(); await this.at('POST', id, '/comments', { body: text }) }

  private async at(method: string, id: string, rest = '', body?: object): Promise<any> {
    try { return await this.hermes.http(method, `${BOARD}/tasks/${encodeURIComponent(id)}${rest}`, body) } catch (error) {
      if (error instanceof AppError && error.status === 404) throw new AppError('task_not_found', 404, 'That task does not exist.')
      throw error
    }
  }

  private async listen(): Promise<void> {
    clearTimeout(this.timer)
    const again = () => { if (!this.stopped && this.hermes.connected) this.timer = setTimeout(() => void this.listen(), 2000).unref() }
    try {
      if (this.cursors.get(FEED) === null) this.cursors.set(FEED, (await this.hermes.http<any>('GET', `${BOARD}/board`)).latest_event_id) // start from now
      const feed = this.feed = await this.hermes.plugin(`${BOARD}/events?since=${this.cursors.get(FEED)}`)
      feed.on('error', () => {})
      feed.on('close', again)
      feed.on('message', data => void this.receive(JSON.parse(String(data))).catch(() => feed.terminate())) // reopening reads it again
    } catch { again() }
  }

  private async receive({ events, cursor }: { events: any[]; cursor: number }) {
    const ids = [...new Set(events.map(e => e.task_id as string))]
    this.changed(ids)
    this.emit('events', events)
    const tasks = new Map<string, Task | null>()
    for (const id of ids) tasks.set(id, await this.get(id).catch(error => { if (error instanceof AppError && error.status === 404) return null; throw error }))
    for (const e of events) {
      const words = WORDS[e.kind], task = tasks.get(e.task_id)
      if (words) this.activity.add({ key: `task:${e.id}`, kind: `task.${e.kind}`, at: ms(e.created_at)!, text: `${words}: ${task?.title ?? e.task_id}`, agentId: task?.assigneeId ?? null, taskId: e.task_id })
    }
    this.cursors.set(FEED, cursor)
  }
}
