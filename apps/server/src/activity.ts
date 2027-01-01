/** The activity timeline: milestones only (who did what, when), never full replies. */
import { EventEmitter } from 'node:events'
import type { Activity, ActivityType } from '@workforce/protocol'
import type { Db } from './db.ts'
import { redact } from './redact.ts'

const KEEP_MS = 90 * 86_400_000

export interface NewActivity {
  /** Identifies the source event, so replays and restarts never record it twice. */
  key: string
  kind: string; text: string; at?: number
  agentId?: string | null; conversationId?: string | null; groupId?: string | null; taskId?: string | null
}

const TYPES: Record<string, ActivityType> = { agent: 'agents', browser: 'agents', routine: 'tasks', task: 'tasks', group: 'groups', approval: 'approvals', question: 'approvals', memory: 'memory', security: 'security', workforce: 'security', device: 'devices' }
const typeOf = (kind: string): ActivityType => TYPES[kind.split('.')[0]!] ?? 'chats'

export class ActivityLog extends EventEmitter<{ added: [Activity] }> {
  constructor(private readonly db: Db) { super() }

  add(item: NewActivity): Activity | null {
    const row = this.db.prepare(`INSERT INTO activity (source_key, at, kind, text, agent_id, conversation_id, group_id, task_id, type)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (source_key) DO NOTHING RETURNING *`)
      .get(item.key, Math.round(item.at ?? Date.now()), item.kind, redact(item.text).slice(0, 500), item.agentId ?? null, item.conversationId ?? null, item.groupId ?? null, item.taskId ?? null, typeOf(item.kind))
    if (!row) return null
    const added = toActivity(row)
    this.emit('added', added)
    return added
  }

  page({ limit, before, agentId, type }: { limit: number; before?: number; agentId?: string; type?: string }): { items: Activity[]; before: number | null } {
    const rows = this.db.prepare(`SELECT * FROM activity WHERE id < ? ${agentId ? 'AND agent_id = ?' : ''} ${type ? 'AND type = ?' : ''} ORDER BY id DESC LIMIT ?`)
      .all(...[before ?? Number.MAX_SAFE_INTEGER, ...(agentId ? [agentId] : []), ...(type ? [type] : []), limit + 1])
    const items = rows.slice(0, limit).map(toActivity)
    return { items, before: rows.length > limit ? items.at(-1)!.id : null }
  }

  /** When each agent last did something. */
  lastActive(): Map<string, number> { return new Map((this.db.prepare('SELECT agent_id AS id, max(at) AS at FROM activity WHERE agent_id IS NOT NULL GROUP BY agent_id').all() as { id: string; at: number }[]).map(r => [r.id, r.at])) }

  prune(now = Date.now()) { this.db.prepare('DELETE FROM activity WHERE at < ?').run(now - KEEP_MS) }
}

const toActivity = (r: any): Activity =>
  ({ id: r.id, at: r.at, type: r.type, kind: r.kind, text: r.text, agentId: r.agent_id, conversationId: r.conversation_id, groupId: r.group_id, taskId: r.task_id })
