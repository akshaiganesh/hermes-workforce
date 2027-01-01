/** Every backend module on a real guard folder and database, with a stand-in for Hermes. */
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { ActivityLog } from '../../src/activity.ts'
import { Agents } from '../../src/agents.ts'
import type { Plans } from '../../src/config.ts'
import { Conversations } from '../../src/conversations.ts'
import { openDatabase } from '../../src/db.ts'
import { Decisions } from '../../src/decisions.ts'
import { Goals } from '../../src/goals.ts'
import { Groups } from '../../src/groups.ts'
import { Memories } from '../../src/memory.ts'
import { TEAM } from '../../src/security/files.ts'
import { SecurityMonitor, type Security } from '../../src/security/monitor.ts'
import { Workforce } from '../../src/security/workforce.ts'
import { Tasks } from '../../src/tasks.ts'
import { FakeHermes, GuardedHome } from './guarded-home.ts'

export const SNAPSHOT = { prompts: [], pending: [], replay_epoch: 'e', last_sequence: 0, running: false, revision: 1, execution_generation: 0, subscription_id: 's' }
const BOARD = '/api/plugins/kanban'

export class Crew {
  readonly home = new GuardedHome(); readonly hermes = new FakeHermes(this.home.path); readonly db = openDatabase(':memory:')
  readonly monitor = new SecurityMonitor(this.hermes as any, this.db); readonly activity = new ActivityLog(this.db); readonly agents = new Agents(this.hermes as any)
  readonly decisions: Decisions; readonly groups: Groups; readonly tasks: Tasks; readonly chats: Conversations; readonly goals: Goals; readonly memories: Memories; readonly workforce: Workforce
  readonly rows = new Map<string, any>(); private readonly opened: Database.Database[] = []
  constructor(security?: Security, plans: Plans = 'ask') {
    const h = this.hermes as any, s = security ?? this.monitor
    this.decisions = new Decisions(this.activity, this.db, s); this.groups = new Groups(h, this.agents, this.decisions, this.activity, this.db, s); this.tasks = new Tasks(h, this.agents, this.activity, this.db, s, plans)
    this.chats = new Conversations(h, this.agents, this.decisions, this.activity, s); this.memories = new Memories(h, this.agents, this.activity, s); this.goals = new Goals(this.chats, this.tasks, s)
    this.tasks.outcomeOf = (task, draft) => this.memories.outcomeOf(task, draft)
    this.workforce = new Workforce(this.monitor, this.tasks, this.groups, this.chats, this.activity, { proofMs: 100 })
    const r = this.hermes.replies; let next = 0
    r['profiles.list'] = () => ({ profiles: [...this.hermes.agents, 'other'].map(name => ({ name })) }); r['session.create'] = () => ({ session_id: `chat-${++next}` }); r['session.resume'] = () => SNAPSHOT; r['session.list'] = () => ({ sessions: [] })
    r[`GET ${BOARD}/board`] = () => ({ columns: [{ name: 'x', tasks: [...this.rows.values()].filter(t => t.status !== 'archived') }] }); r[`GET ${BOARD}/board?include_archived=true`] = () => ({ columns: [{ name: 'x', tasks: [...this.rows.values()] }] })
  }
  /** Puts a task on the pretend board. PATCH changes it. */
  task(id: string, more: object = {}) {
    const row: any = { id, title: 'Find', body: 'x', assignee: 'scout', status: 'triage', session_id: 'chat-1', created_at: 1000 + this.rows.size, parents: [], runs: [], events: [], ...more }; this.rows.set(id, row)
    const titled = (ids: string[]) => ids.map(i => ({ id: i, title: this.rows.get(i)?.title ?? '', status: this.rows.get(i)?.status ?? '' }))
    this.hermes.replies[`GET ${BOARD}/tasks/${id}`] = () => ({ task: row, links: { parents: row.parents, children: [] }, link_tasks: titled(row.parents), comments: [], events: row.events, runs: row.runs })
    this.hermes.replies[`PATCH ${BOARD}/tasks/${id}`] = (b: any) => { for (const [k, v] of Object.entries(b)) if (v !== undefined && k !== 'block_reason') row[k] = v; return { task: row } }
    this.tasks.changed([id]); return row // as the board's own feed would
  }
  moves() { return this.hermes.called(`PATCH ${BOARD}`).map(c => `${c.method.split('/').at(-1)}:${c.params.status}`) }
  sql(query: string, ...args: unknown[]): any[] { const d = new Database(join(this.home.path, 'workforce/guard.db')); try { const s = d.prepare(query); return s.reader ? s.all(...args) : [s.run(...args)] } finally { d.close() } }
  knowledge(query: string, ...args: unknown[]): any[] { const d = new Database(join(this.home.path, 'workforce/knowledge.db')); try { const s = d.prepare(query); return s.reader ? s.all(...args) : [s.run(...args)] } finally { d.close() } }
  breakGuard() { this.hermes.answer = () => { throw new Error('gone') } }
  stop() { this.workforce.stop(); this.monitor.stop(); this.memories.stop(); this.chats.stop(); this.groups.stop(); this.tasks.stop(); for (const d of this.opened) d.close(); this.home.remove() }
}
