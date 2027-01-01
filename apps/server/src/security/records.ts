/** The small database shared with the guard, and this app's own copy of what matters in it. */
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import type { AuditItem } from '@workforce/protocol'
import type { Db } from '../db.ts'
import { redact } from '../redact.ts'
import { TEAM, type Permissions } from './files.ts'

const LEASE_S = 20
const KEEP_MS = 90 * 86_400_000
const GUARD_KEEPS_MS = 29 * 86_400_000
/** In the guard's note on a task that should not start by itself. The same words stand in the guard. */
const FOR_THE_USER = 'your saved memory'
const CHAT = 'id, agent_id AS agentId, goal, group_id AS groupId, created_at AS createdAt'

/** A chat with Main Hermes, as this app knows it. A goal is one the user or its tasks gave a goal. */
export interface WorkforceChat { id: string; agentId: string; goal: string | null; groupId: string | null; createdAt: number }
/** A specialist. The first three keep their permissions; only `active` can change. */
export interface NewMember extends Permissions { id: string; active: boolean; role: string }
export interface Member extends NewMember { builtIn: boolean; /** When its guard was put in place, for agents made while Hermes runs. */ touched: number | null }
type Entry = { key: string; at: number; decision: string; reason?: string; agentId?: string; surface?: string; conversationId?: string; taskId?: string; tool?: string }

const columns = (m: NewMember) => [m.id, Number(m.web), Number(m.todo), Number(m.memory), m.result, Number(m.active), m.role]

export class Records {
  private shared: { db: Db; inode: number } | undefined
  /** `onEntry` hears about each new log entry once. */
  constructor(private readonly own: Db, private readonly onEntry: (entry: Entry) => void = () => {}) {}
  close() { this.shared?.db.close(); this.shared = undefined }

  /** Opens the guard's database, or says why not. Never creates it: a Hermes without the guard is left alone. */
  open(home: string): string | null {
    const path = join(home, 'workforce/guard.db')
    try {
      if (!existsSync(path)) { this.close(); return 'The guard has no records yet.' }
      const inode = statSync(path).ino
      if (this.shared?.inode !== inode) { this.close(); this.shared = { db: new Database(path, { fileMustExist: true, timeout: 300 }), inode } }
      this.sync()
      return null
    } catch (error) { this.close(); return `The guard's records cannot be used (${(error as Error).message}).` }
  }

  renew(code: string) { this.shared?.db.prepare('INSERT OR REPLACE INTO lease VALUES (1, ?, ?)').run(Date.now() / 1000 + LEASE_S, code) }
  revoke() { try { this.shared?.db.prepare('DELETE FROM lease').run() } catch { /* unreadable: the lease runs out by itself */ } }

  /** This app's own list counts. The guard's copy is put right at every check. */
  team(): Member[] {
    const rows = new Map((this.own.prepare('SELECT id, web, todo, memory, result, active, role, touched FROM team ORDER BY created_at, id').all() as any[]).map(r => [r.id as string, { ...r, web: !!r.web, todo: !!r.todo, memory: !!r.memory, active: !!r.active, builtIn: false } as Member]))
    return [...TEAM.specialists.map((id): Member => ({ id, ...TEAM.permissions[id]!, role: TEAM.roles[id]!, active: rows.get(id)?.active ?? true, builtIn: true, touched: null })), ...[...rows.values()].filter(m => !TEAM.specialists.includes(m.id))]
  }
  setMember(m: NewMember, touched: number | null) {
    this.own.prepare('INSERT INTO team (id, web, todo, memory, result, active, role, touched, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET web = excluded.web, todo = excluded.todo, memory = excluded.memory, result = excluded.result, active = excluded.active, role = excluded.role, touched = coalesce(team.touched, excluded.touched)')
      .run(...columns(m), touched, Date.now())
    try { this.shareTeam() } catch { /* unreadable: the next check says so, and puts the list right */ }
  }
  dropMember(id: string) { this.own.prepare('DELETE FROM team WHERE id = ?').run(id); try { this.shared?.db.prepare('DELETE FROM team WHERE id = ?').run(id) } catch { /* as above */ } }
  /** Writes this app's list into the guard's records. Returns who stood there differently. */
  private shareTeam(): string[] {
    if (!this.shared) return []
    const { db } = this.shared, line = (r: unknown[]) => JSON.stringify(r), kept = this.own.prepare('SELECT 1 FROM team WHERE id = ?')
    const want = new Map(this.team().filter(m => !m.builtIn || kept.get(m.id)).map(m => [m.id, columns(m)])), have = new Map((db.prepare('SELECT id, web, todo, memory, result, active, role FROM team').raw().all() as unknown[][]).map(r => [r[0] as string, r]))
    const wrong = [...new Set([...want.keys(), ...have.keys()])].filter(id => line(want.get(id) ?? []) !== line(have.get(id) ?? []))
    db.transaction(() => { for (const id of wrong) { db.prepare('DELETE FROM team WHERE id = ?').run(id); const row = want.get(id); if (row) db.prepare('INSERT INTO team (id, web, todo, memory, result, active, role) VALUES (?, ?, ?, ?, ?, ?, ?)').run(...row) } }).immediate()
    return wrong
  }
  /** An agent for which the running Hermes loaded other guard code than `code`. */
  loadedOther(pid: number, started: number, code: string): string | undefined { return this.read(db => (db.prepare('SELECT agent FROM loads WHERE pid = ? AND at >= ? AND code <> ?').get(pid, started - 5, code) as { agent: string } | undefined)?.agent) }

  /** Null: an ordinary chat, which this app does not restrict. */
  chat(id: string): 'open' | 'closed' | null { const row = this.own.prepare('SELECT closed_at AS closedAt FROM workforce_chats WHERE id = ?').get(id) as { closedAt: number | null } | undefined; return row ? row.closedAt === null ? 'open' : 'closed' : null }
  isChat(id: string): boolean { return this.chat(id) === 'open' || this.ofRoutine(id, TEAM.main) }
  /** Scheduled work the user made in this app. The guard writes down the chat of each run. */
  routines(): { id: string; agentId: string }[] { return this.own.prepare('SELECT id, agent_id AS agentId FROM workforce_routines ORDER BY created_at, id').all() as { id: string; agentId: string }[] }
  private ofRoutine(chat: string, agentId: string): boolean { const job = this.read(db => (db.prepare('SELECT job FROM scheduled WHERE session = ?').get(chat) as { job: string } | undefined)?.job); return !!job && this.routines().some(r => r.id === job && r.agentId === agentId) }
  addRoutine(id: string, agentId: string) { this.own.prepare('INSERT OR IGNORE INTO workforce_routines VALUES (?, ?, ?)').run(id, agentId, Date.now()); this.shared!.db.prepare('INSERT OR REPLACE INTO routines VALUES (?, ?)').run(id, agentId) }
  dropRoutine(id: string) { this.own.prepare('DELETE FROM workforce_routines WHERE id = ?').run(id); try { this.shared?.db.prepare('DELETE FROM routines WHERE job = ?').run(id) } catch { /* unreadable: removed by the next check */ } }
  /** From a group, or the chat other agents write in: marked as untrusted before anything is said in it, so what it saves or shares needs approval.
   *  Because of that mark the second kind may also go on after the guard's records were replaced. */
  addChat(agentId: string, id: string, about: { goal?: string; groupId?: string; botChat?: boolean } = {}) {
    if (about.botChat) this.shared!.db.prepare('INSERT OR IGNORE INTO taint VALUES (?, ?)').run(id, "contains other agents' messages")
    this.own.prepare(`INSERT INTO workforce_chats (id, agent_id, created_at, goal, group_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO ${about.botChat ? 'UPDATE SET closed_at = NULL' : 'NOTHING'}`).run(id, agentId, Date.now(), about.goal ?? null, about.groupId ?? null)
    this.shared!.db.prepare('INSERT OR IGNORE INTO chats VALUES (?)').run(id)
    if (about.groupId) this.shared!.db.prepare('INSERT OR IGNORE INTO taint VALUES (?, ?)').run(id, 'contains a group discussion')
  }
  goals({ limit, before }: { limit: number; before?: number }): WorkforceChat[] { return this.own.prepare(`SELECT ${CHAT} FROM workforce_chats WHERE goal IS NOT NULL AND created_at < ? ORDER BY created_at DESC, id LIMIT ?`).all(before ?? Number.MAX_SAFE_INTEGER, limit) as WorkforceChat[] }
  workforceChat(id: string): WorkforceChat | undefined { return this.own.prepare(`SELECT ${CHAT} FROM workforce_chats WHERE id = ?`).get(id) as WorkforceChat | undefined }
  /** A chat that was not started as a goal becomes one when it gets tasks. */
  nameGoal(id: string, goal: string) { this.own.prepare('UPDATE workforce_chats SET goal = ? WHERE id = ? AND goal IS NULL').run(goal, id) }

  /** This Hermes has, or once had, the guard. Without it there is no workforce here and chats keep their normal tools. */
  everGuarded(): boolean { return !!this.own.prepare('SELECT 1 FROM guard_records').get() }
  stoppedAt(): number | null { return (this.own.prepare('SELECT at FROM workforce_stop').get() as { at: number } | undefined)?.at ?? null }
  setStopped(deviceId: string | null) { this.own.prepare('INSERT OR IGNORE INTO workforce_stop VALUES (1, ?, ?)').run(Date.now(), deviceId) }
  clearStopped() { this.own.prepare('DELETE FROM workforce_stop').run() }
  /** May this task start by itself? Null: the guard has not looked at it yet. Never one the guard marked for the user, or that was started or taken back before. */
  selfStart(id: string): boolean | null {
    if (this.own.prepare('SELECT 1 FROM workforce_settled WHERE id = ?').get(id)) return false
    return this.read(db => db.prepare('SELECT 1 FROM created WHERE task = ?').get(id)) ? !this.note(id)?.includes(FOR_THE_USER) : null
  }
  private settle(id: string) { this.own.prepare('INSERT OR IGNORE INTO workforce_settled VALUES (?, ?)').run(id, Date.now()) }
  authorise(id: string, fingerprint: string) {
    this.settle(id)
    this.own.prepare('INSERT INTO workforce_tasks VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET fingerprint = excluded.fingerprint, at = excluded.at').run(id, fingerprint, Date.now())
    this.shared!.db.prepare('INSERT OR REPLACE INTO tasks VALUES (?, ?)').run(id, fingerprint)
  }
  withdraw(id: string) { this.settle(id); this.own.prepare('DELETE FROM workforce_tasks WHERE id = ?').run(id); try { this.shared?.db.prepare('DELETE FROM tasks WHERE id = ?').run(id) } catch { /* unreadable: removed as forged by the next check */ } }
  isAuthorised(id: string, fingerprint: string): boolean { return !!this.own.prepare('SELECT 1 FROM workforce_tasks WHERE id = ? AND fingerprint = ?').get(id, fingerprint) }
  accepted(id: string): boolean { try { return !!this.shared?.db.prepare('SELECT 1 FROM handoffs WHERE task = ?').get(id) } catch { return false } }
  run(id: number): { code: string; cpuSeconds: number | null; memoryMb: number | null } | undefined {
    try { return this.shared?.db.prepare('SELECT code, cpu_s AS cpuSeconds, rss_mb AS memoryMb FROM runs WHERE run = ?').get(String(id)) as any } catch { return undefined }
  }

  /** What the guard noticed when the task was written. */
  note(taskId: string): string | null { return this.read(db => (db.prepare('SELECT why FROM notes WHERE task = ?').get(taskId) as { why: string } | undefined)?.why) ?? null }
  received(taskId: string): { source: string; text: string }[] { return this.read(db => db.prepare('SELECT DISTINCT source, text FROM received WHERE task = ? LIMIT 100').all(taskId) as { source: string; text: string }[]) ?? [] }
  asked(ref: string) {
    const row = this.read(db => db.prepare('SELECT tool, args, reason, choice, ok FROM asks WHERE ref = ?').get(ref) as any)
    try { return row && { tool: row.tool as string, args: JSON.parse(row.args) as unknown, reason: row.reason as string, choice: row.choice as string | null, ok: row.ok === null ? null : !!row.ok } } catch { return undefined }
  }
  outcome(conversationId: string, command: string, since: number): string | undefined {
    return this.read(db => (db.prepare('SELECT choice FROM outcomes WHERE session = ? AND command = ? AND at >= ? ORDER BY id LIMIT 1').get(conversationId, createHash('sha256').update(command).digest('hex'), since / 1000 - 1) as any)?.choice)
  }
  private read<T>(work: (db: Db) => T): T | undefined { try { return this.shared && work(this.shared.db) } catch { return undefined } }

  incident(reason: string, more: { agentId?: string; taskId?: string } = {}) { this.add({ key: `incident:${Date.now()}:${reason}`, at: Date.now(), decision: 'incident', reason, agentId: more.agentId, taskId: more.taskId }) }
  audit({ limit, before, decision, taskId }: { limit: number; before?: number; decision?: string; taskId?: string }): { items: AuditItem[]; before: number | null } {
    const rows = this.own.prepare(`SELECT id, at, agent_id AS agentId, surface, conversation_id AS conversationId, task_id AS taskId, tool, decision, reason FROM security_log
      WHERE id < ? ${decision ? 'AND decision = ?' : ''} ${taskId ? 'AND task_id = ?' : ''} ORDER BY id DESC LIMIT ?`).all(...[before ?? Number.MAX_SAFE_INTEGER, ...(decision ? [decision] : []), ...(taskId ? [taskId] : []), limit + 1]) as AuditItem[]
    const items = rows.slice(0, limit)
    return { items, before: rows.length > limit ? items.at(-1)!.id : null }
  }
  prune() { this.own.prepare('DELETE FROM security_log WHERE at < ?').run(Date.now() - KEEP_MS) }

  /** Removes approvals that this app did not give. Someone who also edits this app's own database is not noticed. */
  private removeForged() {
    const { db } = this.shared!
    const mine = this.own.prepare('SELECT 1 FROM workforce_tasks WHERE id = ? AND fingerprint = ?')
    for (const t of db.prepare('SELECT id, fingerprint FROM tasks').all() as { id: string; fingerprint: string }[]) if (!mine.get(t.id, t.fingerprint)) {
      db.prepare('DELETE FROM tasks WHERE id = ?').run(t.id); this.incident(`Task ${t.id} was marked as approved by something other than this app. The mark was removed.`, { taskId: t.id })
    }
    for (const { session } of db.prepare('SELECT session FROM chats').all() as { session: string }[]) if (!this.isChat(session)) {
      db.prepare('DELETE FROM chats WHERE session = ?').run(session); this.incident(`Chat ${session} was marked as a workforce chat by something other than this app. The mark was removed.`)
    }
    const planned = this.routines(), there = db.prepare('SELECT job, agent FROM routines').all() as { job: string; agent: string }[]
    for (const r of there) if (!planned.some(p => p.id === r.job && p.agentId === r.agent)) { db.prepare('DELETE FROM routines WHERE job = ?').run(r.job); this.incident(`Routine ${r.job} was added by something other than this app. It was removed from the guard's list.`) }
    for (const p of planned) if (!there.some(r => r.job === p.id && r.agent === p.agentId)) db.prepare('INSERT OR REPLACE INTO routines VALUES (?, ?)').run(p.id, p.agentId)
  }
  /** Copies new audit rows, so deleting the guard's file does not delete the history. */
  private sync() {
    const { db } = this.shared!
    const uid = (db.prepare('SELECT uid FROM meta').get() as any).uid as string
    const known = this.own.prepare('SELECT uid, audit_id AS auditId FROM guard_records').get() as { uid: string; auditId: number } | undefined
    let after = known?.auditId ?? 0
    if (known && known.uid !== uid) {
      // Which chats had read untrusted text is lost with the old file, so none of them may go on.
      this.own.prepare('UPDATE workforce_chats SET closed_at = ? WHERE closed_at IS NULL').run(Date.now()); after = 0
      this.incident("The guard's records were replaced. Earlier workforce chats are closed.")
    }
    const { last } = db.prepare("SELECT coalesce((SELECT max(id) FROM audit), 0) AS last").get() as { last: number }
    if (last < after) {
      // The guard itself drops entries after 30 days. Anything younger was removed by someone else.
      const { at } = this.own.prepare('SELECT at FROM security_log WHERE source_key LIKE ? ORDER BY id DESC LIMIT 1').get(`${uid}:${after}:%`) as { at: number } | undefined ?? { at: Date.now() }
      if (at > Date.now() - GUARD_KEEPS_MS) this.incident("Entries were removed from the guard's audit log.")
      after = last
    }
    const rows = db.prepare('SELECT * FROM audit WHERE id > ? ORDER BY id LIMIT 5000').all(after) as any[]
    this.own.transaction(() => {
      for (const r of rows) this.add({ key: `${uid}:${r.id}:${r.at}`, at: Math.round(r.at * 1000), agentId: r.agent, surface: r.surface, conversationId: r.session, taskId: r.task, tool: r.tool, decision: r.decision, reason: r.reason })
      this.own.prepare('INSERT INTO guard_records VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET uid = excluded.uid, audit_id = excluded.audit_id').run(uid, rows.at(-1)?.id ?? after)
    })()
    this.removeForged()
    const wrong = this.shareTeam()
    if (wrong.length && known?.uid === uid) this.incident(`The permissions of ${wrong.join(', ')} were changed by something other than this app. They were put back.`)
  }
  private add(r: Entry) {
    const added = this.own.prepare('INSERT OR IGNORE INTO security_log (source_key, at, agent_id, surface, conversation_id, task_id, tool, decision, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(r.key, r.at, r.agentId || null, r.surface || null, r.conversationId || null, r.taskId || null, r.tool ?? '', r.decision, redact(r.reason ?? '').slice(0, 500))
    if (added.changes) this.onEntry(r)
  }
}
