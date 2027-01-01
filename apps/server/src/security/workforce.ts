/** Starts the tasks that were approved or need no approval, and stops everything when the user says so or the guard cannot be relied on.
 *  It never decides what work exists or who does it: that is Main Hermes. */
import type { ActivityLog } from '../activity.ts'
import type { Conversations } from '../conversations.ts'
import type { Groups } from '../groups.ts'
import type { Tasks } from '../tasks.ts'
import { AppError } from '../errors.ts'
import type { SecurityMonitor } from './monitor.ts'

const ACTIVE = ['running', 'ready', 'review']
const HOUR_MS = 3_600_000

export class Workforce {
  private wasHealthy = false
  private stopped = false
  private stopping: Promise<void> | undefined
  private readonly proofMs: number
  private releasing: Promise<unknown> = Promise.resolve()
  /** More that ends with everything else, such as the browsers. */
  readonly alsoStop: (() => unknown)[] = []
  constructor(private readonly monitor: SecurityMonitor, private readonly tasks: Tasks, private readonly groups: Groups, private readonly chats: Conversations, private readonly activity: ActivityLog, options: { proofMs?: number } = {}) {
    this.proofMs = options.proofMs ?? 30_000
    monitor.on('changed', ({ healthy, stoppedAt }) => {
      const was = this.wasHealthy; this.wasHealthy = healthy
      if (healthy) void this.releaseWaiting().catch(() => {})
      // This app may have died right after the user's stop was written down, or Hermes was away. Then the work still runs.
      else if (stoppedAt !== null) void this.stopAll('Stopped by you', true)
      else if (was) void this.stopAll('Stopped: the guard cannot be relied on right now')
    })
    monitor.on('logged', e => {
      const place = { at: e.at, agentId: e.agentId || null, conversationId: e.conversationId || null, taskId: e.taskId || null }
      if (e.decision === 'incident') activity.add({ ...place, key: `security:${e.key}`, kind: 'security.incident', text: e.reason ?? '' })
      // One line per agent, place and hour: an agent that keeps trying must not push everything else out of sight.
      if (e.decision === 'block') activity.add({ ...place, key: `refused:${e.agentId}:${e.taskId || e.conversationId}:${Math.floor(e.at / HOUR_MS)}`, kind: 'security.refused', text: `The guard refused ${e.tool || 'a request'}: ${e.reason}` })
    })
    tasks.on('events', events => { for (const e of events) if (e.kind === 'claimed') void this.proveWorker(e.task_id).catch(() => {}); if (events.some(e => e.kind === 'created')) void this.releaseWaiting().catch(() => {}); if (events.some(e => e.kind === 'completed') && this.wasHealthy) void tasks.startNow() /* what waited for it */ })
  }
  stop() { this.stopped = true }

  async stopByUser(deviceId: string | null): Promise<void> {
    this.wasHealthy = false // stopped below, once
    await this.monitor.pause(deviceId)
    this.activity.add({ key: `workforce:stopped:${this.monitor.state.stoppedAt}`, kind: 'workforce.stopped', text: 'You stopped the workforce' })
    await this.stopAll('Stopped by you', true)
  }
  /** Work that outlived the stop would get its permissions back, so nothing may run or wait to run at this point. */
  async resume(): Promise<void> {
    const at = this.monitor.state.stoppedAt
    if (at !== null) {
      await this.stopping // it looked at the work earlier
      await this.stopAll('Stopped by you', true)
      if ((await this.active(true)).length) throw new AppError('still_running', 409, 'Some work could not be ended yet. Try again in a moment.')
    }
    await this.monitor.resume()
    if (at !== null) this.activity.add({ key: `workforce:resumed:${at}`, kind: 'workforce.resumed', text: 'You resumed the workforce' })
  }

  /** New tasks that need no approval, and approved ones that are still on hold because this app or the guard stopped in between. One round at a time. */
  releaseWaiting(): Promise<void> { const round = this.releasing.catch(() => {}).then(() => this.release()); this.releasing = round; return round }
  private async release(): Promise<void> {
    for (let soon = true; soon && !this.stopped;) {
      const work = await this.tasks.newWork(); soon = work.soon
      if (work.ready.length && (await this.monitor.check()).healthy) for (const task of work.ready) this.monitor.authorise(task) // all of them before the first one starts
      if (await this.startApproved() === false) return
      if (soon) await new Promise(r => setTimeout(r, 200))
    }
  }
  private async startApproved(): Promise<boolean> {
    const waiting = await this.tasks.approvedOnHold()
    for (const task of waiting) {
      if (!(await this.monitor.check()).healthy) return false
      await this.tasks.release(task)
    }
    if (waiting.length) await this.tasks.startNow()
    return true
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

  /** The user's stop also takes back what was approved and has not begun, or resuming would start it. */
  private async active(notBegun: boolean) { const team = this.monitor.records.team().map(m => m.id); return [...await this.tasks.cards(ACTIVE), ...notBegun ? await this.tasks.notBegun() : []].filter(c => team.includes(c.assignee ?? '')) }

  /** Each part is stopped even when another cannot be. Nothing starts again until the user starts it. */
  private stopAll(reason: string, notBegun = false): Promise<void> {
    return this.stopping ??= Promise.allSettled([
      this.active(notBegun).then(cards => Promise.allSettled(cards.map(c => this.tasks.stopTask(c.id, reason)))),
      this.groups.stopAll(),
      this.chats.stopAll(),
      ...this.alsoStop.map(async stop => stop()),
    ]).then(() => { this.stopping = undefined })
  }
}
