/** Group conversations: Hermes's hosted rooms. Hermes decides who speaks and enforces the round limits. */
import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import type { Group, GroupMessage, GroupState, Topic } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import type { Agents } from './agents.ts'
import type { Db } from './db.ts'
import type { Decisions } from './decisions.ts'
import { AppError } from './errors.ts'
import { Cursors } from './cursors.ts'
import type { HermesConnection } from './hermes/connection.ts'
import { Latest } from './latest.ts'
import { TEAM } from './security/files.ts'
import type { Security } from './security/monitor.ts'
import { ms, toDecision } from './translate.ts'

const WORKING_POLL_MS = 1500
const LOG_PAGE = 100
const TAIL = 300
const CONCLUDE = `@${TEAM.main} please close this discussion: what was agreed, what is still disputed, and which steps you suggest. Do not start any work yet.`

const toGroup = (r: any, context?: any): Group => ({
  id: r.room_id, name: r.name, purpose: context?.purpose ?? '', leadAgentId: context?.routing === 'lead' ? context.lead_member_id ?? null : null, agentIds: r.members.map((m: any) => m.profile ?? m.member_id), createdAt: ms(r.created_at)!, updatedAt: ms(r.updated_at)!, latestSeq: r.latest_seq ?? 0,
})
const membersOf = (ids: string[]) => ids.map(id => ({ member_id: id, profile: id, handle: id, display_name: id }))
const toGroupMessage = (e: any): GroupMessage | null => {
  const base = { id: e.event_id, seq: e.seq, topicId: e.payload.thread_id ?? null, at: ms(e.created_at)! }
  switch (e.kind) {
    case 'message.user': return { ...base, kind: 'user', agentId: null, text: e.payload.text ?? '' }
    case 'message.member': return { ...base, kind: 'agent', agentId: e.actor.profile ?? e.actor.id, text: e.payload.text ?? '' }
    case 'room.stop_requested': return { ...base, kind: 'notice', agentId: null, text: 'Stopped' }
    case 'room.activity': return e.payload.status === 'bounded' ? { ...base, kind: 'notice', agentId: null, text: 'Paused: the discussion reached its limit' } : null
    case 'room.continued': return { ...base, kind: 'notice', agentId: null, text: 'You let the discussion go on' }
    case 'turn.failed': return { ...base, kind: 'notice', agentId: e.payload.member_id ?? null, text: `${e.payload.member_id ?? 'An agent'} could not reply` }
    default: return null
  }
}

export class Groups extends EventEmitter<{ changed: [string[]]; recovered: [] }> {
  private readonly cursors: Cursors
  private readonly queue = new Latest()
  private readonly polls = new Map<string, NodeJS.Timeout>()
  private readonly open = new Map<string, Set<string>>() // group → decision ids

  /** Groups where agents are speaking now. */
  readonly active = new Map<string, { name: string; agentIds: string[] }>()

  constructor(private readonly hermes: HermesConnection, private readonly agents: Agents, private readonly decisions: Decisions, private readonly activity: ActivityLog, private readonly db: Db, private readonly security: Security) {
    super()
    this.cursors = new Cursors(db)
    hermes.on('event', e => { if (e.type === 'groups.changed') for (const id of e.payload?.room_ids ?? []) this.touched(id) })
    hermes.on('state', state => { if (state === 'connected') void this.recover().catch(() => {}) })
  }
  stop() { for (const timer of this.polls.values()) clearTimeout(timer) }

  async list({ limit, offset }: { limit: number; offset: number }): Promise<{ groups: Group[]; nextOffset: number | null }> {
    const { rooms, next_offset } = await this.hermes.request<any>('groups.list', { limit, offset })
    return { groups: rooms.map((r: any) => toGroup(r)), nextOffset: next_offset ?? null }
  }

  /** The group id comes from the request id, so a retry finds the same group. Main Hermes leads when it takes part. */
  async create({ requestId, name, purpose, agentIds }: { requestId: string; name: string; purpose: string; agentIds: string[] }): Promise<Group> {
    await this.security.require()
    await this.agents.require(...agentIds)
    this.security.requireAgents(agentIds)
    const { room } = await this.call('groups.create', { room_id: `wf-${requestId}`, name, members: membersOf(agentIds) }), context = this.context(agentIds, purpose)
    await this.call('groups.context', { room_id: `wf-${requestId}`, event_id: `${requestId}-context`, ...context })
    return toGroup(room, context)
  }
  private context(agentIds: string[], purpose: string) { return { purpose, notes: '', ...(agentIds.includes(TEAM.main) ? { routing: 'lead', lead_member_id: TEAM.main } : { routing: 'everyone' }) } }

  async update(id: string, requestId: string, change: { name?: string; purpose?: string; agentIds?: string[] }): Promise<void> {
    await this.security.require()
    if (change.agentIds) { await this.agents.require(...change.agentIds); this.security.requireAgents(change.agentIds) }
    const { room, context } = await this.call('groups.state', { room_id: id }), agentIds = change.agentIds ?? toGroup(room).agentIds
    if (change.name !== undefined) await this.call('groups.rename', { room_id: id, event_id: `${requestId}-name`, name: change.name })
    // Before the members: a lead cannot leave while it leads, and cannot lead before it has joined.
    const joins = agentIds.includes(TEAM.main) && !toGroup(room).agentIds.includes(TEAM.main), settings = { room_id: id, event_id: `${requestId}-context`, ...this.context(agentIds, change.purpose ?? context?.purpose ?? '') }
    if (!joins && (change.purpose !== undefined || change.agentIds)) await this.call('groups.context', settings)
    // Each change above makes a new revision, so ask for the one that is current now.
    if (change.agentIds) await this.call('groups.members.update', { room_id: id, event_id: `${requestId}-members`, expected_revision: (await this.call('groups.state', { room_id: id })).room.revision, members: membersOf(change.agentIds) })
    if (joins) await this.call('groups.context', settings)
    this.touched(id)
  }
  async disband(id: string, requestId: string): Promise<void> { await this.call('groups.disband', { room_id: id, cancel_id: `${requestId}-disband` }); this.active.delete(id); this.emit('changed', [id]) }

  async state(id: string): Promise<GroupState> {
    const { room, driver_status: d, context } = await this.call('groups.state', { room_id: id })
    this.syncDecisions(id, d?.pending_actions ?? [])
    const mine = this.open.get(id), tail = await this.log(id, Math.max(0, (room.latest_seq ?? 0) - TAIL), TAIL), paused = this.pauseIn(tail, d)
    return {
      ...toGroup(room, context), topics: this.topics(id), working: !!d?.working, workingTopicId: d?.working ? tail.findLast(e => e.kind === 'message.user')?.payload.thread_id ?? null : null, activeAgentIds: (d?.member_activity ?? []).map((a: any) => a.member_id),
      decisions: this.decisions.list().filter(x => mine?.has(x.id)), maxRounds: d?.max_rounds ?? null, lastError: d?.last_error ?? null,
      paused: paused && { topicId: paused.topicId, continuesLeft: paused.continuesLeft }, stuck: this.cutOff(d).map(a => a.member_id),
    }
  }

  /** Hermes ends a discussion at its limit with an event, and forgets it at the next message there. */
  private pauseIn(tail: any[], d: any): { event: string; topicId: string; continuesLeft: number } | null {
    if (d?.working) return null
    const last = tail.findLast(e => e.kind === 'room.activity' && e.payload.status === 'bounded')
    if (!last) return null
    const { discussion_event_id: event, thread_id: topicId } = last.payload
    if (tail.some(e => e.seq > last.seq && (e.kind === 'room.stop_requested' || e.kind === 'room.continued' && e.payload.discussion_event_id === event || e.kind === 'message.user' && e.payload.thread_id === topicId))) return null
    return { event, topicId, continuesLeft: Math.max(0, (d?.max_continues ?? 5) - tail.filter(e => e.kind === 'room.continued' && e.payload.discussion_event_id === event).length) }
  }
  private cutOff(d: any): any[] { return (d?.pending_actions ?? []).filter((a: any) => a.kind === 'discard' || a.kind === 'retry') }

  /** `after` reads forward from a position; otherwise the newest messages before `before`. With a topic, others are skipped. */
  async messages(id: string, { after, before, limit, topicId }: { after?: number; before?: number; limit: number; topicId?: string }) {
    const pick = (events: any[]) => events.flatMap(e => toGroupMessage(e) ?? []).filter(m => !topicId || m.topicId === topicId) as GroupMessage[]
    if (after !== undefined) {
      const log = await this.call('groups.log', { room_id: id, since_seq: after, limit })
      return { messages: pick(log.events), older: after > 0 ? after + 1 : null, latestSeq: Math.max(after, log.events.at(-1)?.seq ?? 0), hasMore: !!log.has_more }
    }
    const latest = before === undefined ? (await this.call('groups.state', { room_id: id })).room.latest_seq ?? 0 : before - 1
    let end = latest, found: GroupMessage[] = []
    while (end > 0 && found.length < limit) {
      const size = topicId ? LOG_PAGE : Math.min(limit, LOG_PAGE), since = Math.max(0, end - size)
      found = [...pick((await this.call('groups.log', { room_id: id, since_seq: since, limit: end - since })).events), ...found]; end = since
      if (!topicId) break
    }
    if (found.length > limit) { found = found.slice(-limit); end = found[0]!.seq - 1 }
    return { messages: found, older: end > 0 ? end + 1 : null, latestSeq: latest, hasMore: false }
  }
  private async log(id: string, since: number, count: number): Promise<any[]> {
    const events: any[] = []
    while (events.length < count) { const page = await this.call('groups.log', { room_id: id, since_seq: since, limit: LOG_PAGE }); events.push(...page.events); if (!page.has_more || !page.events.length) break; since = page.events.at(-1).seq }
    return events
  }

  /** Without a topic it opens a new one, where the lead chooses who answers. */
  async send(id: string, { requestId, text, topicId }: { requestId: string; text: string; topicId?: string }): Promise<{ topicId: string }> {
    await this.security.require()
    this.security.requireAgents(toGroup((await this.call('groups.state', { room_id: id })).room).agentIds)
    if (topicId !== undefined && !this.topics(id).some(t => t.id === topicId)) throw new AppError('topic_not_found', 404, 'That topic does not exist.')
    const topic = topicId ?? `t-${createHash('sha256').update(`${id}:${requestId}`).digest('hex').slice(0, 24)}`
    await this.call('groups.send', { room_id: id, event_id: requestId, payload: { thread_id: topic, text } })
    if (topicId === undefined) this.addTopic(id, topic, text, Date.now())
    return { topicId: topic }
  }
  async continue(id: string): Promise<void> {
    await this.security.require()
    const { room, driver_status: d } = await this.call('groups.state', { room_id: id }); this.security.requireAgents(toGroup(room).agentIds)
    const paused = this.pauseIn(await this.log(id, Math.max(0, (room.latest_seq ?? 0) - TAIL), TAIL), d)
    if (!paused) throw new AppError('not_paused', 409, 'The discussion is not paused.')
    await this.call('groups.continue', { room_id: id, discussion_event_id: paused.event })
  }
  /** Hermes never summarises by itself, so this is an ordinary question to Main Hermes in the topic. */
  async conclude(id: string, requestId: string, topicId: string): Promise<void> {
    await this.security.require()
    if (!toGroup((await this.call('groups.state', { room_id: id })).room).agentIds.includes(TEAM.main)) throw new AppError('no_lead', 409, 'The main Bot does not take part in this group.')
    await this.send(id, { requestId, text: CONCLUDE, topicId })
  }
  /** Lets go of replies that a crash cut off. Hermes cannot repeat them safely, so the user asks again. */
  async drop(id: string): Promise<void> {
    for (const a of this.cutOff((await this.call('groups.state', { room_id: id })).driver_status)) await this.call('groups.discard', { room_id: id, member_id: a.member_id, task_id: a.task_id, execution_generation: a.execution_generation })
    this.touched(id)
  }
  private topics(id: string): Topic[] { return this.db.prepare('SELECT id, title, created_at AS createdAt FROM group_topics WHERE group_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 200').all(id) as Topic[] }
  private addTopic(group: string, id: string, title: string, at: number) { this.db.prepare('INSERT OR IGNORE INTO group_topics VALUES (?, ?, ?, ?)').run(group, id, title.replace(/\s+/g, ' ').trim().slice(0, 80), at) }

  async stopWork(id: string): Promise<void> { await this.call('groups.stop', { room_id: id }) }
  /** Stops every group that is working. One that cannot be stopped does not keep the others going. */
  async stopAll(): Promise<void> {
    for (let offset: number | null = 0; offset !== null;) {
      const page: { groups: Group[]; nextOffset: number | null } = await this.list({ limit: 50, offset })
      await Promise.allSettled(page.groups.map(async g => { if ((await this.call('groups.state', { room_id: g.id })).driver_status?.working) await this.stopWork(g.id) }))
      offset = page.nextOffset
    }
  }

  private async call(method: string, params: object): Promise<any> {
    try { return await this.hermes.request(method, params as any) } catch (error) {
      if (/not found|unknown room|does not exist/i.test((error as Error).message) || /not_found/.test((error as any).data?.reason ?? '')) throw new AppError('group_not_found', 404, 'That group does not exist.')
      throw error
    }
  }

  private touched(id: string) {
    this.emit('changed', [id])
    void this.refresh(id)
  }

  /** Record what happened and look for approvals. Hermes does not announce group approvals, so look again while agents work. */
  refresh(id: string): Promise<void> {
    return this.queue.run(id, () => this.doRefresh(id))
  }

  private async doRefresh(id: string) {
    const { room, driver_status: d } = await this.call('groups.state', { room_id: id }), wasActive = this.active.has(id)
    if (d?.working) this.active.set(id, { name: room.name, agentIds: (d.member_activity ?? []).map((a: any) => a.member_id) }); else this.active.delete(id)
    if (this.syncDecisions(id, d?.pending_actions ?? []) || wasActive !== this.active.has(id)) this.emit('changed', [id])
    let since = this.cursors.get(`group:${id}`) ?? 0
    for (;;) {
      const log = await this.call('groups.log', { room_id: id, since_seq: since, limit: 100 })
      for (const e of log.events) {
        const m = toGroupMessage(e)
        if (m?.kind === 'user' && m.topicId) this.addTopic(id, m.topicId, m.text, m.at) // the first message names the topic
        if (m) this.activity.add({ key: `group:${id}:${m.seq}`, kind: `group.${m.kind}`, at: m.at, text: m.text, agentId: m.agentId, groupId: id })
        since = e.seq
      }
      this.cursors.set(`group:${id}`, since)
      if (!log.has_more) break
    }
    clearTimeout(this.polls.get(id))
    if (d?.working && this.hermes.connected) this.polls.set(id, setTimeout(() => void this.refresh(id), WORKING_POLL_MS).unref())
    else this.polls.delete(id)
  }

  private syncDecisions(groupId: string, actions: any[]): boolean {
    const before = this.open.get(groupId) ?? new Set<string>(), now = new Set<string>()
    for (const a of actions) {
      if (a.kind !== 'approval' || !a.approval) continue
      const decision = toDecision(a.approval, { agentId: a.member_id, groupId, taskId: a.task_id })
      now.add(decision.id)
      this.decisions.add(decision, async ({ choice }) => {
        if (choice !== 'deny') await this.security.require()
        const { result } = await this.call('groups.approve', { room_id: groupId, member_id: a.member_id, task_id: a.task_id, execution_generation: a.execution_generation, request_id: a.request_id, choice })
        return result?.status === 'resolved'
      })
    }
    for (const id of before) if (!now.has(id)) this.decisions.settle(id)
    this.open.set(groupId, now)
    return before.size !== now.size
  }

  private async recover() {
    for (let offset: number | null = 0; offset !== null;) {
      const page: { groups: Group[]; nextOffset: number | null } = await this.list({ limit: 50, offset })
      for (const g of page.groups) {
        if (this.cursors.get(`group:${g.id}`) === null) this.cursors.set(`group:${g.id}`, g.latestSeq) // don't import old history
        await this.refresh(g.id)
      }
      offset = page.nextOffset
    }
    this.emit('recovered')
  }
}
