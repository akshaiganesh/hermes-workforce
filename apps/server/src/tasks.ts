/** Tasks: Hermes's board. Hermes hands them to workers; this only creates, reads and stops them for the user. */
import { EventEmitter } from 'node:events'
import type WebSocket from 'ws'
import type { Task, TaskDetail } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import type { Agents } from './agents.ts'
import { Cursors } from './cursors.ts'
import type { Db } from './db.ts'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'
import { ms } from './translate.ts'

const BOARD = '/api/plugins/kanban'
const FEED = 'tasks'
const WORDS: Record<string, string> = {
  created: 'Task created', claimed: 'Task started', completed: 'Task finished', blocked: 'Task stopped', unblocked: 'Task ready again', assigned: 'Task assigned',
  commented: 'New comment', crashed: 'Worker crashed', timed_out: 'Task ran out of time', gave_up: 'Hermes gave up on the task', archived: 'Task archived',
}

const toTask = (t: any): Task => ({
  id: t.id, title: t.title, body: t.body ?? '', status: t.status, assigneeId: t.assignee || null, createdBy: t.created_by || null, summary: t.latest_summary ?? null,
  createdAt: ms(t.created_at), startedAt: ms(t.started_at), completedAt: ms(t.completed_at),
})

export class Tasks extends EventEmitter<{ changed: [string[]] }> {
  private readonly cursors: Cursors
  private feed: WebSocket | undefined
  private timer: NodeJS.Timeout | undefined
  private stopped = false

  constructor(private readonly hermes: HermesConnection, private readonly agents: Agents, private readonly activity: ActivityLog, db: Db) {
    super()
    this.cursors = new Cursors(db)
    hermes.on('state', state => { if (state === 'connected') void this.listen(); else this.feed?.terminate() })
  }
  stop() { this.stopped = true; clearTimeout(this.timer); this.feed?.terminate() }

  async list({ status, limit }: { status?: string; limit: number }): Promise<Task[]> {
    const { columns } = await this.hermes.http<any>('GET', `${BOARD}/board`)
    const tasks = columns.flatMap((c: any) => !status || c.name === status ? c.tasks : []).map(toTask) as Task[]
    return tasks.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, limit)
  }

  async get(id: string): Promise<TaskDetail> {
    const d = await this.at('GET', id)
    return {
      ...toTask(d.task), result: d.task.result ?? null, parentIds: d.links.parents, childIds: d.links.children,
      comments: d.comments.map((c: any) => ({ author: c.author ?? '', text: c.body, at: ms(c.created_at) })),
      events: d.events.map((e: any) => ({ id: e.id, kind: e.kind, at: ms(e.created_at) })),
      runs: d.runs.map((r: any) => ({ id: r.id, agentId: r.profile ?? null, status: r.status, outcome: r.outcome ?? null, error: r.error ?? null, startedAt: ms(r.started_at), endedAt: ms(r.ended_at) })),
    }
  }

  async create(requestId: string, task: { title: string; body?: string; assigneeId?: string; parentIds?: string[]; maxMinutes?: number }): Promise<Task> {
    if (task.assigneeId) await this.agents.require(task.assigneeId)
    const created = await this.hermes.http<any>('POST', `${BOARD}/tasks`, {
      title: task.title, body: task.body ?? null, assignee: task.assigneeId ?? null, parents: task.parentIds ?? [], idempotency_key: requestId,
      ...(task.maxMinutes ? { max_runtime_seconds: task.maxMinutes * 60 } : {}),
    })
    return toTask(created.task)
  }

  async edit(id: string, change: { title?: string; body?: string; assigneeId?: string }): Promise<Task> {
    if (change.assigneeId) await this.agents.require(change.assigneeId)
    return toTask((await this.at('PATCH', id, '', { title: change.title, body: change.body, assignee: change.assigneeId })).task)
  }
  /** Ends the worker and parks the task, so Hermes does not hand it out again until it is started. */
  async stopTask(id: string, reason?: string): Promise<Task> {
    return toTask((await this.at('PATCH', id, '', { status: 'blocked', block_reason: reason || 'Stopped by the user' })).task)
  }
  async startTask(id: string): Promise<Task> { return toTask((await this.at('PATCH', id, '', { status: 'ready' })).task) }
  async comment(id: string, text: string): Promise<void> { await this.at('POST', id, '/comments', { body: text }) }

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
    this.emit('changed', ids)
    const tasks = new Map<string, Task | null>()
    for (const id of ids) tasks.set(id, await this.get(id).catch(error => { if (error instanceof AppError && error.status === 404) return null; throw error }))
    for (const e of events) {
      const words = WORDS[e.kind], task = tasks.get(e.task_id)
      if (words) this.activity.add({ key: `task:${e.id}`, kind: `task.${e.kind}`, at: ms(e.created_at)!, text: `${words}: ${task?.title ?? e.task_id}`, agentId: task?.assigneeId ?? null, taskId: e.task_id })
    }
    this.cursors.set(FEED, cursor)
  }
}
