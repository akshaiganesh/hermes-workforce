/** Everything agents are waiting for the user to decide. Hermes owns each decision; this is only the current list,
 *  rebuilt from Hermes whenever the backend starts or reconnects. */
import { EventEmitter } from 'node:events'
import type { Decision } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import { AppError } from './errors.ts'

export interface Answer { choice?: string; answer?: string }
/** Passes an answer to Hermes. False means Hermes had already settled it. */
type Respond = (answer: Answer) => Promise<boolean>

const closed = () => new AppError('decision_closed', 410, 'This was already answered or has expired.')

export class Decisions extends EventEmitter<{ needed: [Decision]; settled: [string] }> {
  private readonly open = new Map<string, { decision: Decision; respond: Respond }>()
  private readonly answering = new Set<string>()

  constructor(private readonly activity: ActivityLog) { super() }

  list(): Decision[] {
    return [...this.open.values()].map(o => o.decision).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
  }

  add(decision: Decision, respond: Respond) {
    const known = this.open.has(decision.id)
    this.open.set(decision.id, { decision, respond })
    if (known) return
    this.record('asked', decision, decision.kind === 'approval' ? `Asked to run: ${decision.action}` : `Asked: ${decision.action}`)
    this.emit('needed', decision)
  }

  settle(id: string) { if (this.open.delete(id)) this.emit('settled', id) }

  async answer(id: string, answer: Answer): Promise<void> {
    const entry = this.open.get(id)
    if (!entry || this.answering.has(id)) throw closed()
    const { decision, respond } = entry
    if (decision.kind === 'approval' ? !decision.choices.includes(answer.choice ?? '') : !answer.answer?.trim())
      throw new AppError('invalid_choice', 400, decision.kind === 'approval' ? `Choose one of: ${decision.choices.join(', ')}.` : 'Write an answer.')
    this.answering.add(id)
    try {
      const accepted = await respond(answer)
      this.settle(id)
      if (!accepted) throw closed()
      this.record('answered', decision, decision.kind === 'approval' ? `You chose "${answer.choice}" for: ${decision.action}` : `You answered: ${answer.answer}`)
    } finally {
      this.answering.delete(id)
    }
  }

  private record(what: 'asked' | 'answered', d: Decision, text: string) {
    this.activity.add({ key: `decision:${d.id}:${what}`, kind: `${d.kind}.${what}`, text, agentId: d.agentId, conversationId: d.conversationId, groupId: d.groupId })
  }
}
