/** Group conversations: Hermes's hosted rooms. Hermes decides who speaks and enforces the round limits. */
import { EventEmitter } from 'node:events'
import type { Group, GroupMessage, GroupState } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import type { Agents } from './agents.ts'
import type { Db } from './db.ts'
import type { Decisions } from './decisions.ts'
import { AppError } from './errors.ts'
import { Cursors } from './cursors.ts'
import type { HermesConnection } from './hermes/connection.ts'
import { Latest } from './latest.ts'
import type { Security } from './security/monitor.ts'
import { ms, toDecision } from './translate.ts'

const THREAD = 'main'
const WORKING_POLL_MS = 1500

const toGroup = (r: any): Group => ({
  id: r.room_id, name: r.name, agentIds: r.members.map((m: any) => m.profile ?? m.member_id), createdAt: ms(r.created_at)!, updatedAt: ms(r.updated_at)!, latestSeq: r.latest_seq ?? 0,
})
const toGroupMessage = (e: any): GroupMessage | null => {
  const base = { id: e.event_id, seq: e.seq, at: ms(e.created_at)! }
  switch (e.kind) {
    case 'message.user': return { ...base, kind: 'user', agentId: null, text: e.payload.text ?? '' }
    case 'message.member': return { ...base, kind: 'agent', agentId: e.actor.profile ?? e.actor.id, text: e.payload.text ?? '' }
    case 'room.stop_requested': return { ...base, kind: 'notice', agentId: null, text: 'Stopped' }
    case 'turn.failed': return { ...base, kind: 'notice', agentId: e.payload.member_id ?? null, text: `${e.payload.member_id ?? 'An agent'} could not reply` }
    default: return null
  }
}

export class Groups extends EventEmitter<{ changed: [string[]] }> {
  private readonly cursors: Cursors
  private readonly queue = new Latest()
  private readonly polls = new Map<string, NodeJS.Timeout>()
  private readonly open = new Map<string, Set<string>>() // group → decision ids

  constructor(private readonly hermes: HermesConnection, private readonly agents: Agents, private readonly decisions: Decisions, private readonly activity: ActivityLog, db: Db, private readonly security: Security) {
    super()
    this.cursors = new Cursors(db)
    hermes.on('event', e => { if (e.type === 'groups.changed') for (const id of e.payload?.room_ids ?? []) this.touched(id) })
    hermes.on('state', state => { if (state === 'connected') void this.recover().catch(() => {}) })
  }
  stop() { for (const timer of this.polls.values()) clearTimeout(timer) }

  async list({ limit, offset }: { limit: number; offset: number }): Promise<{ groups: Group[]; nextOffset: number | null }> {
    const { rooms, next_offset } = await this.hermes.request<any>('groups.list', { limit, offset })
    return { groups: rooms.map(toGroup), nextOffset: next_offset ?? null }
  }

  async create(requestId: string, name: string, agentIds: string[]): Promise<Group> {
    await this.security.require()
    await this.agents.require(...agentIds)
    this.security.requireAgents(agentIds)
    const members = agentIds.map(id => ({ member_id: id, profile: id, handle: id, display_name: id }))
    // The group id comes from the request id, so a retry finds the same group.
    return toGroup((await this.call('groups.create', { room_id: `wf-${requestId}`, name, members })).room)
  }

  async state(id: string): Promise<GroupState> {
    const { room, driver_status: d } = await this.call('groups.state', { room_id: id })
    this.syncDecisions(id, d?.pending_actions ?? [])
    const mine = this.open.get(id)
    return {
      ...toGroup(room), working: !!d?.working, activeAgentIds: (d?.member_activity ?? []).map((a: any) => a.member_id),
      decisions: this.decisions.list().filter(x => mine?.has(x.id)), maxRounds: d?.max_rounds ?? null, lastError: d?.last_error ?? null,
    }
  }

  /** `after` reads forward from a position; otherwise the newest messages before `before`. */
  async messages(id: string, { after, before, limit }: { after?: number; before?: number; limit: number }) {
    let since = after
    if (since === undefined) {
      const end = before ?? (await this.call('groups.state', { room_id: id })).room.latest_seq + 1
      since = Math.max(0, end - 1 - limit)
      limit = end - 1 - since
    }
    const log = limit > 0 ? await this.call('groups.log', { room_id: id, since_seq: since, limit }) : { events: [], latest_seq: 0 }
    return {
      messages: log.events.flatMap((e: any) => toGroupMessage(e) ?? []) as GroupMessage[],
      older: since > 0 ? since + 1 : null, latestSeq: Math.max(since, log.events.at(-1)?.seq ?? 0), hasMore: !!log.has_more && after !== undefined,
    }
  }

  async send(id: string, requestId: string, text: string): Promise<void> {
    await this.security.require()
    this.security.requireAgents(toGroup((await this.call('groups.state', { room_id: id })).room).agentIds)
    await this.call('groups.send', { room_id: id, event_id: requestId, payload: { thread_id: THREAD, text } })
  }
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
  private refresh(id: string): Promise<void> {
    return this.queue.run(id, () => this.doRefresh(id))
  }

  private async doRefresh(id: string) {
    const { driver_status: d } = await this.call('groups.state', { room_id: id })
    if (this.syncDecisions(id, d?.pending_actions ?? [])) this.emit('changed', [id])
    let since = this.cursors.get(`group:${id}`) ?? 0
    for (;;) {
      const log = await this.call('groups.log', { room_id: id, since_seq: since, limit: 100 })
      for (const e of log.events) {
        const m = toGroupMessage(e)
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
  }
}
