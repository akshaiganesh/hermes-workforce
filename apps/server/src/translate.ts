/** Hermes's shapes → this app's shapes. Unknown events become null, so a Hermes update adds nothing unexpected. */
import { createHash } from 'node:crypto'
import type { ConversationEvent, Message, ToolCall } from '@workforce/protocol'
import type { Asked } from './decisions.ts'
import type { HermesEvent } from './hermes/connection.ts'

const RESULT_LIMIT = 4000
/** The guard answers with this, without asking the model, when Main Hermes hears about progress that needs no reply. The same words stand in the guard. */
export const NO_REPLY = '(progress notice, no reply needed)'
export const ms = (seconds: unknown) => typeof seconds === 'number' ? Math.round(seconds * 1000) : null
const str = (value: unknown) => typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value)
const short = (text: string, limit = RESULT_LIMIT) => text.length > limit ? text.slice(0, limit) + '…' : text

const toolCall = (p: any): ToolCall => ({ id: str(p.tool_id ?? p.tool_call_id), name: str(p.name ?? p.tool_name), summary: str(p.context), args: p.args ?? {} })

export function toEvent({ type, payload: p = {} }: HermesEvent): ConversationEvent | null {
  switch (type) {
    case 'message.start': return { kind: 'turn.started', requestId: p.user_submission_id ?? null, text: str(p.user_text) }
    case 'message.delta': return p.text === NO_REPLY ? null : { kind: 'text', text: str(p.text) }
    case 'reasoning.delta': return { kind: 'reasoning', text: str(p.text) }
    case 'tool.start': return { kind: 'tool.started', tool: toolCall(p) }
    case 'tool.complete': return { kind: 'tool.finished', id: str(p.tool_id ?? p.tool_call_id), name: str(p.name), ok: !p.is_error, result: short(str(p.result)) }
    case 'subagent.start': return { kind: 'delegation.started', id: str(p.subagent_id), goal: str(p.goal) }
    case 'subagent.tool': case 'subagent.progress': return { kind: 'delegation.progress', id: str(p.subagent_id), text: short(str(p.text)) }
    case 'subagent.complete': return { kind: 'delegation.finished', id: str(p.subagent_id), status: str(p.status), summary: short(str(p.summary)) }
    case 'message.complete': return {
      kind: 'turn.finished', text: p.text === NO_REPLY ? '' : str(p.text),
      outcome: p.status === 'interrupted' || p.outcome === 'cancelled' ? 'interrupted' : p.outcome === 'completed' && p.status !== 'error' ? 'completed' : 'failed',
    }
    case 'notice': case 'error': return { kind: 'notice', text: str(p.text ?? p.message) }
    default: return null
  }
}

/** Hermes also offers "session" and "always", which allow later actions nobody has seen. This app never offers them. */
const OFFERED = (choice: string) => choice !== 'always' && choice !== 'session'

export function toDecision(p: any, where: { agentId: string; conversationId?: string; groupId?: string; taskId?: string }): Asked {
  const { kind, prompt_id, execution_generation, command, description, question, why, choices, multi_select, created_at, deadline_at, timeout_s, remaining_s, request_id, ...details } = p
  const key = [where.agentId, where.conversationId, where.groupId, where.taskId, execution_generation, prompt_id].join('|')
  return {
    id: createHash('sha256').update(key).digest('base64url').slice(0, 24),
    kind: kind === 'clarify' ? 'question' : 'approval',
    agentId: where.agentId, conversationId: where.conversationId ?? null, groupId: where.groupId ?? null, taskId: where.taskId ?? null,
    action: str(kind === 'clarify' ? question : command || description), reason: str(description), why: str(why),
    details, choices: (choices ?? []).filter(OFFERED), multiSelect: !!multi_select, createdAt: ms(created_at), expiresAt: ms(deadline_at),
  }
}

export function toMessage(row: any, fallbackId: string): Message | null {
  const at = ms(row.timestamp)
  if (row.role === 'tool') {
    const tool = toolCall(row)
    return { id: tool.id || fallbackId, role: 'tool', text: '', at, tool }
  }
  const role = row.role === 'user' ? 'user' : row.role === 'assistant' ? 'agent' : null
  if (!role || row.display_kind === 'hidden' || row.text === NO_REPLY) return null
  const id = row.row_id == null ? fallbackId : String(row.row_id), text = str(row.text)
  // Hermes writes its own messages to an agent as if the user had sent them. Only its mark tells them apart, never the words.
  if (row.display_kind === 'internal_notification') return text.startsWith('[Message withheld') ? null : { id, role: 'notice', text: toNotice(text), at }
  return { id, role, text, at }
}
const toNotice = (text: string) => { const [, what, title] = /^\[kanban\] Task \S+ (.+?)\.?\nTitle: (.+)/.exec(text) ?? []; return title ? `Task "${title}" ${what}` : text }

/** Where a streamed reply has got to. Hermes numbers text by segment and character, and merges chunks when it replays them,
 *  so position (not event number) decides what is new. */
export class TextPosition {
  private segment: unknown
  private length = 0

  /** The part of this chunk not seen before. */
  take({ text, segment, offset }: { text?: unknown; segment?: unknown; offset?: unknown }): string {
    if (typeof text !== 'string') return ''
    if (typeof offset !== 'number') return text
    if (segment !== this.segment) { this.segment = segment; this.length = 0 }
    const characters = [...text] // Hermes counts whole characters; JavaScript would count an emoji as two
    const fresh = characters.slice(Math.max(0, this.length - offset))
    this.length = Math.max(this.length, offset + characters.length)
    return fresh.join('')
  }
}
