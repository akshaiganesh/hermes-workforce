/** Hermes's shapes → this app's shapes. Unknown events become null, so a Hermes update adds nothing unexpected. */
import { createHash } from 'node:crypto'
import type { ChatModel, ConnectRequest, ConversationEvent, Message, ToolCall } from '@workforce/protocol'
import type { Asked } from './decisions.ts'
import type { HermesEvent } from './hermes/connection.ts'

const RESULT_LIMIT = 4000
/** The guard answers with this, without asking the model, when Main Hermes hears about progress that needs no reply. The same words stand in the guard. */
export const NO_REPLY = '(progress notice, no reply needed)'
/** What an agent says when it has nothing to say. The same word as in Hermes; nobody needs to read it. */
export const SILENT = '[SILENT]'
const unsaid = (text: unknown) => text === NO_REPLY || typeof text === 'string' && text.trim() === SILENT
export const ms = (seconds: unknown) => typeof seconds === 'number' ? Math.round(seconds * 1000) : null
const str = (value: unknown) => typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value)
const short = (text: string, limit = RESULT_LIMIT) => text.length > limit ? text.slice(0, limit) + '…' : text

const toolCall = (p: any): ToolCall => ({ id: str(p.tool_id ?? p.tool_call_id), name: str(p.name ?? p.tool_name), summary: str(p.context), args: p.args ?? {} })

export function toEvent({ type, payload: p = {} }: HermesEvent): ConversationEvent | null {
  switch (type) {
    case 'message.start': return { kind: 'turn.started', requestId: p.user_submission_id ?? null, text: sentWith(str(p.user_text)).text }
    case 'message.delta': return p.text === NO_REPLY ? null : { kind: 'text', text: str(p.text) }
    case 'reasoning.delta': return { kind: 'reasoning', text: str(p.text) }
    case 'tool.start': return { kind: 'tool.started', tool: toolCall(p) }
    case 'tool.complete': return { kind: 'tool.finished', id: str(p.tool_id ?? p.tool_call_id), name: str(p.name), ok: !p.is_error, result: short(str(p.result)) }
    case 'subagent.start': return { kind: 'delegation.started', id: str(p.subagent_id), goal: str(p.goal) }
    case 'subagent.tool': case 'subagent.progress': return { kind: 'delegation.progress', id: str(p.subagent_id), text: short(str(p.text)) }
    case 'subagent.complete': return { kind: 'delegation.finished', id: str(p.subagent_id), status: str(p.status), summary: short(str(p.summary)) }
    case 'message.complete': return {
      kind: 'turn.finished', text: unsaid(p.text) ? '' : str(p.text),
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
  if (!role || row.display_kind === 'hidden' || unsaid(row.text)) return null
  const id = row.row_id == null ? fallbackId : String(row.row_id), text = str(row.text)
  // Hermes writes its own messages to an agent as if the user had sent them. Only its mark tells them apart, never the words.
  if (row.display_kind === 'internal_notification') return text.startsWith('[Message withheld') ? null : { id, role: 'notice', text: toNotice(text), at }
  if (role === 'agent') return { id, role, text, at }
  const { files, ...said } = sentWith(text)
  return { id, role, ...said, at, ...(files.length ? { files } : {}) }
}
/** What the user typed, and the files they sent along. Hermes keeps both in one text: a line per file, and the contents of documents below it. */
function sentWith(whole: string): { text: string; files: string[] } {
  const files: string[] = [], kept: string[] = []
  for (const line of whole.split(/\n\n--- (?:Attached Context|Context Warnings) ---\n/)[0]!.split('\n')) {
    const [, media, quoted, bare] = /^(?:\[(?:Image|Audio|Video) attached at: ([^\n\]|]+?)(?: \| [^\n\]]*)?\]|@file:(?:(?:["'`])(.+)["'`]|(\S+)))$/.exec(line) ?? [], path = media ?? quoted ?? bare
    if (path) files.push(path); else kept.push(line)
  }
  return files.length ? { text: kept.filter(l => !/^\[screenshot(?: detail=\w+)?\]$/.test(l)).join('\n').trim(), files } : { text: whole, files }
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

/** Holds back the first letters of a reply while they could still become the word for "nothing to say". */
export class Opening {
  private held = ''
  private over = false
  take(text: string): string {
    if (this.over) return text
    this.held += text
    if (SILENT.startsWith(this.held.trimStart())) return ''
    this.over = true
    return this.held
  }
}

const WORDS: Record<string, string> = { gpt: 'GPT', oss: 'OSS', glm: 'GLM', mimo: 'MiMo', deepseek: 'DeepSeek', minimax: 'MiniMax', allam: 'ALLaM', xai: 'xAI' }
const SIZE = /^\d+(\.\d+)?[bkm]$/i
/** `claude-haiku-5-5` → `Claude Haiku 5.5`. The maker in front and a date at the end say nothing to people. */
export function modelName(id: string): string {
  const [base = id, label] = id.split('/').at(-1)!.split(':')
  const parts = base.replace(/-20\d{6}$/, '').replace(/(?<=-\d)-(?=\d(-|$))/g, '.').split(/[-_]+/).filter(Boolean)
  const words = parts.map(w => WORDS[w.toLowerCase()] ?? (SIZE.test(w) ? w.toUpperCase() : w.replace(/^[a-z]/, c => c.toUpperCase())))
  return words.join(' ').replace(/^GPT (?=\d)/, 'GPT-') + (label ? ` (${label})` : '')
}
export const toModel = (info: any): ChatModel | null => typeof info?.model === 'string' && info.model ? { id: info.model, name: modelName(info.model), provider: str(info.provider) } : null

const KINDS = { connector: 'app', mcp: 'tools', plugin: 'plugin', skill: 'skill' } as const
const STATES: Record<string, ConnectRequest['items'][number]['state']> = { pending: 'waiting', initiated: 'waiting', connected: 'connected', skipped: 'skipped' }
/** A connection Hermes asks for in a chat. Null once it is settled. */
export function toConnect(p: any): ConnectRequest | null {
  if (!p?.op_id || p.settled) return null
  return { id: p.op_id, suggested: p.display?.suggested ?? [], items: (p.targets ?? []).map((t: any) => ({
    name: str(t.name), title: str(t.display) || modelName(str(t.name)), kind: KINDS[t.kind as keyof typeof KINDS] ?? 'tools', remove: t.action === 'remove' || t.action === 'disable', state: STATES[t.state] ?? 'failed', detail: str(t.detail || t.description), url: /^https:\/\//.test(t.connect_url ?? '') ? t.connect_url : null,
    runs: t.launch?.target ?? t.repo ?? null, needs: (t.required_env ?? []).map((n: any) => ({ name: str(n.name), label: str(n.prompt) || str(n.name), secret: !!n.secret, required: !!n.required })),
  })) }
}
