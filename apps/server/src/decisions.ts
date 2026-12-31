/** What agents ask the user to decide. Hermes owns each open question; this shows it, passes on one exact answer and keeps what happened.
 *  An answer counts only for what was shown: it carries a fingerprint of the whole request. */
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { Decision, DecisionState } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import { consequence } from './consequences.ts'
import type { Db } from './db.ts'
import { AppError } from './errors.ts'

const KEEP_MS = 90 * 86_400_000
/** The guard notes how a request ended a moment after Hermes withdraws it. */
const LATE_MS = 1500

export interface Answer { digest: string; choice?: string; answer?: string }
/** A request as Hermes describes it. The rest is added here. */
export type Asked = Pick<Decision, 'id' | 'kind' | 'agentId' | 'conversationId' | 'groupId' | 'taskId' | 'action' | 'reason' | 'why' | 'details' | 'choices' | 'multiSelect' | 'createdAt' | 'expiresAt'>
/** Passes an answer to Hermes. False means Hermes had already settled it. */
type Respond = (answer: Answer) => Promise<boolean>
/** What the guard wrote down about a request, if there is a guard. */
export interface GuardNotes {
  asked(ref: string): { tool: string; args: unknown; reason: string; choice: string | null; ok: boolean | null } | undefined
  outcome(conversationId: string, command: string, since: number): string | undefined
}
interface Open { decision: Decision; respond: Respond; ref: string | undefined }

const ENDED: Record<string, DecisionState> = { once: 'approved', session: 'approved', always: 'approved', deny: 'denied', timeout: 'expired' }
const WORDS: Record<DecisionState, string> = { pending: 'Waiting', approved: 'You approved', denied: 'You refused', answered: 'You answered', expired: 'Nobody answered in time', failed: 'Approved, but it failed', closed: 'Closed without an answer here' }
const REF = / ?\(ref ([0-9a-f]{12})\)/

export class Decisions extends EventEmitter<{ needed: [Decision]; settled: [string] }> {
  private readonly open = new Map<string, Open>()
  private readonly answering = new Set<string>()

  constructor(private readonly activity: ActivityLog, private readonly db: Db, private readonly guard?: GuardNotes) { super() }

  list(): Decision[] { return [...this.open.values()].map(o => o.decision).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)) }

  history({ limit, before }: { limit: number; before?: number }): { decisions: Decision[]; before: number | null } {
    const rows = this.db.prepare("SELECT * FROM decisions WHERE state <> 'pending' AND seq < ? ORDER BY seq DESC LIMIT ?").all(before ?? Number.MAX_SAFE_INTEGER, limit + 1) as any[]
    return { decisions: rows.slice(0, limit).map(toDecision), before: rows.length > limit ? rows[limit - 1].seq : null }
  }

  add(asked: Asked, respond: Respond) {
    const ref = REF.exec(`${asked.reason} ${asked.action}`)?.[1], note = ref ? this.guard?.asked(ref) : undefined
    const plain = (text: string) => text.replace(REF, '').replace('[workforce-guard] ', '')
    const tool = note?.tool ?? (typeof (asked.details as any)?.approval_kind === 'string' ? (asked.details as any).approval_kind : asked.kind === 'approval' ? 'terminal' : null)
    const shown = { ...asked, action: plain(note ? note.reason : asked.action), reason: plain(asked.reason), tool, args: note?.args ?? null }
    const decision: Decision = {
      ...shown, consequence: asked.kind === 'approval' ? consequence(tool) : '', hidden: /\*{3}|\[(redacted|hidden)/i.test(`${asked.action} ${asked.reason} ${JSON.stringify(shown.args)}`),
      digest: createHash('sha256').update(JSON.stringify(shown)).digest('hex'), state: 'pending', endedAt: null, answer: null, answeredBy: null,
    }
    const known = this.open.get(decision.id)
    if (known && known.decision.digest === decision.digest) { known.respond = respond; return } // heard again, as after reconnecting
    // Written down before anyone can see it: a request that cannot be recorded cannot be approved.
    this.db.prepare("INSERT INTO decisions (id, body, ref, state, asked_at) VALUES (?, ?, ?, 'pending', ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body, ref = excluded.ref, state = 'pending', ended_at = NULL")
      .run(decision.id, JSON.stringify(decision), ref ?? null, decision.createdAt ?? Date.now())
    this.open.set(decision.id, { decision, respond, ref })
    if (!known) this.record('asked', decision, decision.kind === 'approval' ? `Asked to: ${decision.action}` : `Asked: ${decision.action}`)
    this.emit('needed', decision)
  }

  /** Hermes no longer waits for this. While our own answer is on its way, `answer` writes the end. */
  settle(id: string) {
    const entry = this.open.get(id)
    if (!entry || !this.open.delete(id)) return
    if (!this.answering.has(id)) this.finishUnseen(entry)
    this.emit('settled', id)
  }

  async answer(id: string, answer: Answer, device: { id: string; name: string }): Promise<void> {
    const entry = this.open.get(id)
    if (!entry || this.answering.has(id)) throw this.closed(id)
    const { decision, respond } = entry, approval = decision.kind === 'approval'
    if (answer.digest !== decision.digest) throw new AppError('decision_changed', 409, 'The request is not the one you were shown. Look at it again.')
    if (approval ? !decision.choices.includes(answer.choice ?? '') : !answer.answer?.trim())
      throw new AppError('invalid_choice', 400, approval ? `Choose one of: ${decision.choices.join(', ')}.` : 'Write an answer.')
    if (decision.expiresAt !== null && decision.expiresAt < Date.now()) { this.settle(id); throw this.closed(id) }
    this.answering.add(id)
    try {
      this.db.prepare('UPDATE decisions SET answer = ?, device_id = ?, answered_by = ? WHERE id = ?').run(approval ? answer.choice : answer.answer, device.id, device.name, id)
      let accepted: boolean
      try { accepted = await respond(answer) } catch (error) {
        this.db.prepare('UPDATE decisions SET answer = NULL, device_id = NULL, answered_by = NULL WHERE id = ?').run(id)
        if (!this.open.has(id)) this.finishUnseen(entry)
        throw error
      }
      if (this.open.delete(id)) this.emit('settled', id)
      if (!accepted) {
        this.db.prepare('UPDATE decisions SET answer = NULL, device_id = NULL, answered_by = NULL WHERE id = ?').run(id)
        this.finishUnseen(entry); throw this.closed(id)
      }
      this.finish(decision, approval ? answer.choice === 'deny' ? 'denied' : 'approved' : 'answered')
    } finally { this.answering.delete(id) }
  }

  /** A tool finished. If it was approved here and went wrong, the approval says so. */
  ran(conversationId: string, command: string | null, ok: boolean) {
    if (ok) return
    const rows = this.db.prepare("SELECT * FROM decisions WHERE state = 'approved' AND ended_at > ? ORDER BY seq DESC LIMIT 20").all(Date.now() - 3_600_000) as any[]
    for (const row of rows) {
      const d = toDecision(row)
      if (d.conversationId === conversationId && (row.ref ? this.guard?.asked(row.ref)?.ok === false : command !== null && d.action === command)) return this.finish(d, 'failed')
    }
  }

  /** After a start or reconnect, once everything open was listed again: whatever is still marked as waiting is over. */
  reconcile() {
    for (const row of this.db.prepare("SELECT * FROM decisions WHERE state = 'pending'").all() as any[]) if (!this.open.has(row.id)) this.finishUnseen({ decision: toDecision(row), ref: row.ref ?? undefined })
  }

  prune(now = Date.now()) { this.db.prepare('DELETE FROM decisions WHERE asked_at < ?').run(now - KEEP_MS) }

  /** It ended without an answer from this app. Say how only if someone knows. */
  private finishUnseen({ decision, ref }: Pick<Open, 'decision' | 'ref'>, late = false) {
    const choice = ref ? this.guard?.asked(ref)?.choice : decision.conversationId ? this.guard?.outcome(decision.conversationId, decision.action, decision.createdAt ?? 0) : undefined
    const state = (choice && ENDED[choice]) || (decision.expiresAt !== null && decision.expiresAt <= Date.now() + 1000 ? 'expired' : 'closed')
    if (state !== 'closed' || !late) this.finish(decision, state)
    if (state === 'closed' && !late && this.guard) setTimeout(() => { if (this.db.open) this.finishUnseen({ decision, ref }, true) }, LATE_MS).unref()
  }
  private finish(decision: Decision, state: DecisionState) {
    this.db.prepare('UPDATE decisions SET state = ?, ended_at = coalesce(ended_at, ?) WHERE id = ?').run(state, Date.now(), decision.id)
    if (state !== 'closed') this.record(state, decision, `${WORDS[state]}: ${decision.action}`)
  }
  private closed(id: string) {
    const row = this.db.prepare('SELECT * FROM decisions WHERE id = ?').get(id) as any
    return new AppError('decision_closed', 410, row && row.state !== 'pending' ? `This is over. ${WORDS[row.state as DecisionState]}${row.answered_by ? ` on ${row.answered_by}` : ''}.` : 'This was already answered or has expired.')
  }
  private record(what: string, d: Decision, text: string) {
    this.activity.add({ key: `decision:${d.id}:${what}`, kind: `${d.kind}.${what}`, text, agentId: d.agentId, conversationId: d.conversationId, groupId: d.groupId, taskId: d.taskId })
  }
}

const toDecision = (row: any): Decision => ({ ...JSON.parse(row.body), state: row.state, endedAt: row.ended_at, answer: row.answer, answeredBy: row.answered_by })
