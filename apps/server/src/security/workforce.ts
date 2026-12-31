/** Lets Main Hermes's tasks start, one check each, and stops everything when the guard cannot be relied on.
 *  It never decides what work exists or who does it: that is Main Hermes. */
import type { Conversations } from '../conversations.ts'
import type { Groups } from '../groups.ts'
import type { Tasks } from '../tasks.ts'
import { TEAM } from './files.ts'
import type { SecurityMonitor } from './monitor.ts'

const ACTIVE = ['running', 'ready', 'todo', 'review']

export class Workforce {
  private wasHealthy = false
  private stopped = false
  private readonly proofMs: number
  constructor(private readonly monitor: SecurityMonitor, private readonly tasks: Tasks, private readonly groups: Groups, private readonly chats: Conversations, options: { proofMs?: number } = {}) {
    this.proofMs = options.proofMs ?? 30_000
    monitor.on('changed', ({ healthy }) => {
      const was = this.wasHealthy; this.wasHealthy = healthy
      if (healthy) void this.releaseWaiting().catch(() => {})
      else if (was) void this.stopAll()
    })
    tasks.on('events', events => {
      if (events.some(e => e.kind === 'created')) void this.releaseWaiting().catch(() => {})
      for (const e of events) if (e.kind === 'claimed') void this.proveWorker(e.task_id).catch(() => {})
    })
  }
  stop() { this.stopped = true }

  /** Tasks on hold that Main Hermes created in one of our workforce chats. Any other task stays on hold. */
  async releaseWaiting(): Promise<void> {
    for (const card of await this.tasks.cards(['triage'])) {
      const { task, links } = await this.tasks.raw(card.id)
      if (!task?.session_id || !this.monitor.isWorkforceChat(task.session_id) || !TEAM.specialists.includes(task.assignee)) continue
      if (!(await this.monitor.check()).healthy) return
      this.monitor.authorise({ id: task.id, title: task.title, body: task.body ?? '', assigneeId: task.assignee })
      await this.tasks.release(task.id, links.parents.length > 0)
    }
  }

  /** Every worker writes a record when the guard loads in it. No record, no work. */
  async proveWorker(taskId: string): Promise<void> {
    for (const end = Date.now() + this.proofMs; !this.stopped;) {
      const { task, runs } = await this.tasks.raw(taskId)
      if (task.status !== 'running') return
      const run = runs.findLast((r: any) => r.status === 'running')
      if (run && this.monitor.records.run(run.id)?.code === this.monitor.shipped) return
      if (Date.now() > end) {
        await this.tasks.stopTask(taskId, 'Stopped: the worker ran without the guard').catch(() => {})
        await this.monitor.workerUnguarded(task.assignee, taskId)
        return
      }
      await new Promise(r => setTimeout(r, Math.min(500, this.proofMs / 4)))
    }
  }

  /** Each part is stopped even when another cannot be. Nothing starts again until the user starts it. */
  private async stopAll(): Promise<void> {
    await Promise.allSettled([
      this.tasks.cards(ACTIVE).then(cards => Promise.allSettled(cards.filter(c => TEAM.specialists.includes(c.assignee ?? '')).map(c => this.tasks.stopTask(c.id, 'Stopped: the guard cannot be relied on right now')))),
      this.groups.stopAll(),
      ...this.monitor.records.chats().map(c => this.chats.interrupt(c.agentId, c.id)),
    ])
  }
}
