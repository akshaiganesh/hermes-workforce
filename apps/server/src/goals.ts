/** Goals: a chat with Main Hermes and the tasks it created there. Hermes keeps both; this shows them together and lets
 *  the user approve the exact plan once before anything starts. */
import { createHash } from 'node:crypto'
import type { Goal, GoalDetail, Plan } from '@workforce/protocol'
import type { Conversations } from './conversations.ts'
import { AppError } from './errors.ts'
import { TEAM } from './security/files.ts'
import type { Security } from './security/monitor.ts'
import type { WorkforceChat } from './security/records.ts'
import type { Tasks } from './tasks.ts'

interface Row { task: any; parentIds: string[] }

export class Goals {
  constructor(private readonly chats: Conversations, private readonly tasks: Tasks, private readonly security: Security) {}

  /** `requestId` makes both steps exactly-once in Hermes: the chat and its first message. */
  async create({ requestId, text, groupId }: { requestId: string; text: string; groupId?: string }): Promise<GoalDetail> {
    await this.security.require()
    const { id } = await this.chats.create(TEAM.main, requestId, { title: text.replace(/\s+/g, ' ').trim().slice(0, 60), goal: text, groupId, workforce: true })
    await this.chats.send(TEAM.main, id, { requestId, text, images: [] })
    return this.get(id)
  }

  async list({ limit, before }: { limit: number; before?: number }): Promise<{ goals: Goal[]; before: number | null }> {
    const byChat = await this.byChat()
    for (const [id, tasks] of byChat) if (this.security.chat(id)?.goal === null) this.security.nameGoal(id, tasks.at(0).title)
    const chats = this.security.goals({ limit: limit + 1, before }), page = chats.slice(0, limit)
    return { goals: page.map(c => this.toGoal(c, byChat.get(c.id) ?? [])), before: chats.length > limit ? page.at(-1)!.createdAt : null }
  }

  async get(id: string): Promise<GoalDetail> {
    const chat = this.security.chat(id)
    if (!chat) throw new AppError('goal_not_found', 404, 'That goal does not exist.')
    const rows = await this.rows(id)
    return { ...this.toGoal(chat, rows.map(r => r.task)), tasks: rows.map(r => ({ ...this.tasks.toTask(r.task), parentIds: r.parentIds })), plan: this.plan(rows) }
  }

  /** Starts the tasks of this plan, if they still say exactly what the user saw. */
  async approve(id: string, digest: string): Promise<GoalDetail> {
    await this.security.require()
    await this.tasks.fresh()
    const rows = await this.rows(id), waiting = rows.filter(r => this.tasks.waitsForPlan(r.task)), plan = this.plan(rows)
    if (plan && plan.digest !== digest) throw new AppError('plan_changed', 409, 'The plan is not the one you were shown. Look at it again.')
    this.security.requireAgents(waiting.map(r => r.task.assignee), 'specialists')
    // All are approved before the first one starts. What a crash leaves on hold is started later.
    for (const { task } of waiting) this.security.authorise({ id: task.id, title: task.title, body: task.body ?? '', assigneeId: task.assignee })
    for (const { task } of waiting) await this.tasks.release(task)
    return this.get(id)
  }

  private plan(rows: Row[]): Plan | null {
    const tasks = rows.filter(r => this.tasks.waitsForPlan(r.task)).map(({ task: t, parentIds }) => ({ id: t.id as string, title: t.title as string, body: (t.body ?? '') as string, assigneeId: (t.assignee || null) as string | null, parentIds, note: this.security.note(t.id) }))
    return tasks.length ? { digest: createHash('sha256').update(JSON.stringify(tasks)).digest('hex'), tasks } : null
  }

  private async byChat(): Promise<Map<string, any[]>> {
    const byChat = new Map<string, any[]>()
    for (const t of (await this.tasks.rows()).toSorted((a, b) => a.created_at - b.created_at)) if (t.session_id && this.security.isWorkforceChat(t.session_id)) byChat.set(t.session_id, [...byChat.get(t.session_id) ?? [], t])
    return byChat
  }

  /** Read one by one, because the board does not say which task needs which. A goal has at most eight. */
  private async rows(chat: string): Promise<Row[]> {
    const rows = await Promise.all(((await this.byChat()).get(chat) ?? []).map(async t => { const d = await this.tasks.raw(t.id); return { task: { ...d.task, latest_summary: t.latest_summary }, parentIds: d.links.parents } }))
    const depth = new Map<string, number>(), of = (r: Row, seen: string[] = []): number => {
      if (!depth.has(r.task.id)) depth.set(r.task.id, seen.includes(r.task.id) ? 0 : Math.max(0, ...r.parentIds.flatMap(p => { const parent = rows.find(x => x.task.id === p); return parent ? [1 + of(parent, [...seen, r.task.id])] : [] })))
      return depth.get(r.task.id)!
    }
    return rows.toSorted((a, b) => of(a) - of(b) || a.task.created_at - b.task.created_at)
  }

  private toGoal(chat: WorkforceChat, rows: any[]): Goal {
    const tasks = rows.map(t => this.tasks.toTask(t)), count = (...states: string[]) => tasks.filter(t => states.includes(t.state)).length
    const last = tasks.filter(t => t.completedAt ?? t.startedAt).toSorted((a, b) => (b.completedAt ?? b.startedAt!) - (a.completedAt ?? a.startedAt!))[0]
    return {
      id: chat.id, agentId: chat.agentId, goal: chat.goal ?? '', createdAt: chat.createdAt, groupId: chat.groupId, total: tasks.length, done: count('done'), running: count('running'), waitingForApproval: count('approval'),
      needsYou: tasks.filter(t => t.needsYou && t.state !== 'approval').length, latest: last ? `${last.state === 'done' ? 'Finished' : 'Started'}: ${last.title}` : null,
    }
  }
}
