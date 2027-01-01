/** What each agent is doing now, worked out from facts each time. Nothing here is stored. */
import { EventEmitter } from 'node:events'
import type { Agent, SecurityState } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import type { Agents, Profile } from './agents.ts'
import type { Conversations } from './conversations.ts'
import type { Decisions } from './decisions.ts'
import type { Groups } from './groups.ts'
import type { HermesConnection } from './hermes/connection.ts'
import { TEAM } from './security/files.ts'
import type { Security } from './security/monitor.ts'
import type { Member } from './security/records.ts'
import type { Tasks } from './tasks.ts'

const SETTLE_MS = 250

export class AgentStatus extends EventEmitter<{ changed: [Agent[]] }> {
  private last: Profile[] | undefined
  private told = ''
  private timer: NodeJS.Timeout | undefined

  constructor(private readonly hermes: HermesConnection, private readonly agents: Agents, private readonly chats: Conversations, private readonly groups: Groups, private readonly tasks: Tasks, private readonly decisions: Decisions, private readonly activity: ActivityLog, private readonly security: Security, private readonly guard: () => SecurityState) {
    super()
    const soon = () => this.soon()
    hermes.on('state', soon); chats.on('changed', soon); chats.on('elsewhere', soon); groups.on('changed', soon); tasks.on('changed', soon); decisions.on('needed', soon); decisions.on('settled', soon)
  }
  stop() { clearTimeout(this.timer) }

  /** Many things change together, so look once they settled and speak only when something is different. */
  soon() {
    this.timer ??= setTimeout(() => {
      this.timer = undefined
      void this.list().then(agents => {
        const now = JSON.stringify(agents.map(a => ({ ...a, lastActiveAt: null })))
        if (now !== this.told) { this.told = now; this.emit('changed', agents) }
      }, () => {})
    }, SETTLE_MS).unref()
  }

  /** While Hermes is away: the agents it had, all offline. */
  async list(): Promise<Agent[]> {
    if (this.hermes.connected || !this.last) this.last = await this.agents.list()
    const rows = this.hermes.connected ? await this.tasks.rows().catch(() => []) : [], active = this.activity.lastActive(), members = new Map(this.security.members().map(m => [m.id, m]))
    return this.last.map((p): Agent => {
      const member = members.get(p.id)
      return { ...p, kind: p.id === TEAM.main ? 'main' : member ? member.builtIn ? 'built_in' : 'custom' : 'outside', enabled: member?.active ?? true, role: p.id === TEAM.main ? TEAM.roles[p.id]! : member?.role ?? null, lastActiveAt: active.get(p.id) ?? null, ...this.now(p.id, rows, member) }
    })
  }

  private now(id: string, rows: any[], member?: Member): Pick<Agent, 'status' | 'statusReason' | 'activity'> {
    const at = (text: string, place: { conversationId?: string | null; groupId?: string | null; taskId?: string | null } = {}) => ({ text, conversationId: null, groupId: null, taskId: null, ...place })
    if (!this.hermes.connected) return { status: 'offline', statusReason: 'Hermes is not connected. This affects every agent.', activity: null }
    const busy = (activity: Agent['activity']) => ({ status: 'busy' as const, statusReason: activity!.text, activity }), waiting = (activity: Agent['activity']) => ({ status: 'waiting' as const, statusReason: activity!.text, activity })
    const decision = this.decisions.list().find(d => d.agentId === id)
    if (decision) return waiting(at(decision.kind === 'question' ? 'Asks you something' : 'Needs your approval', decision))
    const task = rows.find(t => t.status === 'running' && t.assignee === id), chat = this.chats.running().find(c => c.agentId === id), group = [...this.groups.active].find(([, g]) => g.agentIds.includes(id)), elsewhere = this.chats.busyElsewhere().get(id)
    if (task) return busy(at(`Task: ${task.title}`, { taskId: task.id, conversationId: null }))
    if (chat) return busy(at('Answering in a chat', { conversationId: chat.id }))
    if (group) return busy(at(`Group: ${group[1].name}`, { groupId: group[0] }))
    if (elsewhere !== undefined) return busy(at(`Working in ${elsewhere || 'another app'}`))
    const plan = id === TEAM.main ? rows.find(t => this.tasks.waitsForPlan(t)) : undefined, stuck = rows.find(t => t.assignee === id && !this.tasks.waitsForPlan(t) && this.tasks.toTask(t).needsYou)
    if (plan) return waiting(at('A plan waits for your approval', { conversationId: plan.session_id }))
    if (stuck) return waiting(at(`Task needs you: ${stuck.title}`, { taskId: stuck.id }))
    const { healthy, problems, installed } = this.guard()
    if (member && !member.active) return { status: 'disabled', statusReason: 'You switched it off. It gets no work and answers nowhere.', activity: null }
    if ((member || id === TEAM.main) && !healthy && (installed || id !== TEAM.main)) return { status: 'chat_only', statusReason: problems[0]?.message ?? 'The workforce has not been checked yet.', activity: null }
    return { status: 'available', statusReason: 'Ready', activity: null }
  }
}
