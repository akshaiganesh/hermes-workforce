/** What agents remember, for the user to read and correct. Hermes keeps each agent's own notes; the guard's knowledge file keeps
 *  the specialists' history and what the whole team shares. Nothing an agent proposes becomes active before the user accepts it. */
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { SHARED, type Memory, type MemoryPlace, type MemoryProposal } from '@workforce/protocol'
import type { ActivityLog } from './activity.ts'
import type { Agents } from './agents.ts'
import type { Db } from './db.ts'
import { AppError } from './errors.ts'
import type { HermesConnection } from './hermes/connection.ts'
import { homeOf, TEAM } from './security/files.ts'
import type { Security } from './security/monitor.ts'
import { ms } from './translate.ts'

const OLD_MS = 30 * 86_400_000
const LIMITS = { memory: 2200, user: 1375 } // Hermes's own, unless its settings say otherwise
const CARD_LIMIT = 1200 // Hermes shortens longer notes in its list
const LOOK_MS = 1500
const NOTE = /^memory:(memory|profile):\d+:[0-9a-f]+$/ // the same address also changes skills, which are not ours to touch
const sha = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const missing = () => new AppError('memory_not_found', 404, 'There is no such memory.')
const outdated = () => new AppError('memory_changed', 409, 'This memory changed in the meantime. Look at it again.')
const text = (value: unknown) => typeof value === 'string' ? value : ''

interface Entry { id: number; owner: string; kind: Memory['kind']; title: string; text: string; source: string; task: string; session: string; author: string; state: string; at: number; checked: number; replaces: number | null }
const entryId = (e: Entry) => `k:${e.id}-${sha(e.title, e.text, e.state).slice(0, 10)}`
const toMemory = (e: Entry): Memory => ({ id: entryId(e), owner: e.owner, kind: e.kind, title: e.title, text: e.text, source: e.source, taskId: e.task || null, author: e.author, at: ms(e.at), checkedAt: ms(e.checked), old: Date.now() - e.checked * 1000 > OLD_MS })
const proposalDigest = (e: Entry) => sha(e.kind, e.title, e.text, e.source, e.replaces, e.author)

/** An agent's own entries and what it has proposed to the team. */
const OF_AGENT = "(owner = ? OR owner = ? AND state = 'proposed' AND author = ?)"

export class Memories extends EventEmitter<{ changed: [] }> {
  private shared: { db: Db; inode: number } | undefined
  private known: ReadonlySet<string> = new Set()
  private timer: NodeJS.Timeout | undefined

  constructor(private readonly hermes: HermesConnection, private readonly agents: Agents, private readonly activity: ActivityLog, private readonly security: Security) { super() }
  stop() { clearTimeout(this.timer); this.shared?.db.close(); this.shared = undefined }

  // ---- Reading ----

  async places(): Promise<MemoryPlace[]> {
    const proposals = await this.proposals(), db = this.file()
    const count = (owner: string) => (db?.prepare("SELECT count(*) AS n FROM entries WHERE owner = ? AND state = 'active'").get(owner) as { n: number } | undefined)?.n ?? 0
    const places = await Promise.all((await this.owners()).map(async (owner): Promise<MemoryPlace> => {
      const notes = await this.notes(owner), size = (kind: string) => { const own = notes.filter(n => n.kind === kind); return own.reduce((n, m) => n + m.text.length, 0) + Math.max(0, own.length - 1) * 3 }
      const limit = this.limits(owner), profile = owner === TEAM.main
      return { owner, used: size('note'), limit: limit.memory, profileUsed: profile ? size('profile') : null, profileLimit: profile ? limit.user : null, proposals: proposals.filter(p => p.owner === owner).length, entries: notes.length + count(owner) }
    }))
    return db ? [...places, { owner: SHARED, used: 0, limit: null, profileUsed: null, profileLimit: null, proposals: proposals.filter(p => p.owner === SHARED).length, entries: count(SHARED) }] : places
  }

  /** An agent's own notes come first, then its history, newest first. */
  async list(owner: string, { limit, before, search, kind }: { limit: number; before?: number; search?: string; kind?: string }): Promise<{ memories: Memory[]; before: number | null }> {
    await this.require(owner)
    const words = search?.toLowerCase(), like = `%${(search ?? '').replace(/[\\%_]/g, '\\$&')}%`
    const notes = before || owner === SHARED ? [] : (await this.notes(owner)).filter(m => (!kind || m.kind === kind) && (!words || m.text.toLowerCase().includes(words)))
    const rows = (this.file()?.prepare(`SELECT * FROM entries WHERE owner = ? AND state = 'active' AND id < ? ${kind ? 'AND kind = ?' : ''} AND (title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\') ORDER BY id DESC LIMIT ?`)
      .all(...[owner, before ?? Number.MAX_SAFE_INTEGER, ...(kind ? [kind] : []), like, like, limit + 1]) ?? []) as Entry[]
    return { memories: [...notes, ...rows.slice(0, limit).map(toMemory)], before: rows.length > limit ? rows[limit - 1]!.id : null }
  }

  /** What waits for the user: notes Hermes holds back, and facts a specialist wants to share. */
  async proposals(): Promise<MemoryProposal[]> {
    const own = await Promise.all((await this.owners()).map(async agent => (await this.pending(agent)).map((i): MemoryProposal => {
      const ops: any[] = i.operations ?? [], actions = new Set(ops.map(o => o.action))
      return {
        id: `h:${agent}:${i.id}`, digest: sha(agent, i.target, ops.map(o => [o.action, o.target, o.before, o.after])), owner: agent, agentId: agent, change: actions.size === 1 && actions.has('add') ? 'add' : actions.size === 1 && actions.has('remove') ? 'remove' : 'change',
        title: i.target === 'user' ? 'About you' : 'Own notes', text: ops.map(o => text(o.after)).filter(Boolean).join('\n\n') || (ops.length ? '' : text(i.summary)), oldText: ops.map(o => text(o.before)).filter(Boolean).join('\n\n'), source: '', taskId: null, conversationId: null, at: ms(i.created_at), outdated: !!i.stale,
      }
    })))
    const shared = (this.file()?.prepare("SELECT * FROM entries WHERE state = 'proposed' ORDER BY id").all() ?? []) as Entry[]
    return [...own.flat(), ...shared.map((e): MemoryProposal => {
      const old = e.replaces === null ? undefined : this.entry(e.replaces)
      return { id: `k:${e.id}`, digest: proposalDigest(e), owner: e.owner, agentId: e.author, change: old ? 'change' : 'add', title: e.title, text: e.text, oldText: old?.text ?? '', source: e.source, taskId: e.task || null, conversationId: e.session || null, at: ms(e.at), outdated: e.replaces !== null && old?.state !== 'active' }
    })]
  }

  // ---- Changing ----

  async share(entry: { kind: 'fact' | 'rule'; title: string; text: string; source?: string }): Promise<Memory> {
    const db = this.needFile(), now = Date.now() / 1000
    const { lastInsertRowid } = db.prepare("INSERT INTO entries (owner, kind, title, text, source, author, state, at, checked) VALUES (?, ?, ?, ?, ?, 'user', 'active', ?, ?)").run(SHARED, entry.kind, entry.title, entry.text, entry.source ?? '', now, now)
    this.noted('added', SHARED)
    return toMemory(this.entry(Number(lastInsertRowid))!)
  }

  async edit(owner: string, id: string, change: { title?: string; text: string }): Promise<void> {
    await this.require(owner)
    const note = this.noteId(owner, id)
    if (note) await this.node('PUT', owner, { id: note, content: change.text })
    else {
      const e = this.exact(owner, id), db = this.needFile(), now = Date.now() / 1000
      db.transaction(() => {
        db.prepare("UPDATE entries SET state = 'replaced' WHERE id = ?").run(e.id)
        db.prepare("INSERT INTO entries (owner, kind, title, text, source, task, session, author, state, at, checked, replaces) VALUES (?, ?, ?, ?, ?, ?, ?, 'user', 'active', ?, ?, ?)").run(owner, e.kind, change.title ?? e.title, change.text, e.source, e.task, e.session, e.at, now, e.id)
      }).immediate()
    }
    this.noted('changed', owner)
  }

  async confirm(owner: string, id: string): Promise<void> {
    await this.require(owner)
    this.needFile().prepare('UPDATE entries SET checked = ? WHERE id = ?').run(Date.now() / 1000, this.exact(owner, id).id); this.emit('changed')
  }

  /** With its older versions, so a deleted fact does not live on in the file. */
  async remove(owner: string, id: string): Promise<void> {
    await this.require(owner)
    const note = this.noteId(owner, id)
    if (note) await this.node('DELETE', owner, { id: note })
    else { const e = this.exact(owner, id); this.needFile().prepare('WITH RECURSIVE old(id) AS (SELECT ? UNION SELECT e.replaces FROM entries e JOIN old ON e.id = old.id WHERE e.replaces IS NOT NULL) DELETE FROM entries WHERE id IN old').run(e.id) }
    this.noted('removed', owner)
  }

  /** Each item is accepted only if it still says what the user was shown. */
  async decide(items: { id: string; digest: string }[], accept: boolean): Promise<{ done: number; failed: { id: string; message: string }[] }> {
    const now = new Map((await this.proposals()).map(p => [p.id, p])), failed: { id: string; message: string }[] = []; let done = 0
    for (const { id, digest } of items) {
      try {
        const p = now.get(id)
        if (!p) throw new AppError('proposal_closed', 410, 'This was already decided.')
        if (p.digest !== digest) throw outdated()
        const [where, a, b] = id.split(':')
        if (where === 'h') {
          const r = await this.hermes.http<any>('POST', `/api/memory/pending/${b}/${accept ? 'approve' : 'discard'}?profile=${a}`, undefined, a)
          if (!r.ok) throw new AppError('hermes_refused', 409, text(r.failed?.[0]?.error) || 'Hermes could not save this.')
        } else this.decideShared(Number(a), digest, accept)
        done++; this.noted(accept ? 'accepted' : 'refused', p.owner, p.agentId)
      } catch (error) {
        if (!(error instanceof AppError)) throw error
        failed.push({ id, message: error.message })
      }
    }
    return { done, failed }
  }

  /** The app sends nothing, so only the user knows what came of a draft. The writer learns from it. */
  async outcome(taskId: string, draft: string, result: string): Promise<void> {
    const db = this.needFile(), now = Date.now() / 1000
    db.prepare(`INSERT INTO entries (owner, kind, title, text, source, task, author, state, at, checked) VALUES ('writer', 'outcome', ?, ?, ?, ?, 'user', 'active', ?, ?)
      ON CONFLICT (owner, kind, title, source) WHERE state = 'active' AND owner <> 'shared' DO UPDATE SET text = excluded.text, checked = excluded.checked`).run(draft, result, `task ${taskId}`, taskId, now, now)
    this.noted('added', 'writer')
  }
  outcomeOf(taskId: string, draft: string): string | null { return (this.file()?.prepare("SELECT text FROM entries WHERE owner = 'writer' AND kind = 'outcome' AND title = ? AND source = ? AND state = 'active'").get(draft, `task ${taskId}`) as { text: string } | undefined)?.text ?? null }

  /** Looks for new proposals soon, once for many calls. Hermes does not announce them. */
  look() {
    this.timer ??= setTimeout(() => {
      this.timer = undefined
      void this.proposals().then(all => {
        const before = this.known, now = this.known = new Set(all.map(p => p.id))
        // After a restart everything is new here, but the timeline keeps each key once.
        for (const p of all.filter(x => !before.has(x.id))) this.activity.add({ key: `memory:proposed:${p.id}:${p.digest}`, kind: 'memory.proposed', text: p.owner === SHARED ? 'Proposed something to share with the team' : 'Wants to remember something', agentId: p.agentId, taskId: p.taskId })
        if (before.size !== now.size || all.some(p => !before.has(p.id))) this.emit('changed')
      }).catch(() => {})
    }, LOOK_MS).unref()
  }

  // ---- Hermes's notes ----

  private async owners(): Promise<string[]> { const known = new Set((await this.agents.list()).map(a => a.id)); return [TEAM.main, ...this.security.members().map(m => m.id)].filter(a => known.has(a)) }
  private async require(owner: string) { if (owner !== SHARED && !(await this.owners()).includes(owner)) throw missing() }

  private async notes(agent: string): Promise<Memory[]> {
    const { memory = [], nodes = [] } = await this.hermes.http<any>('GET', `/api/learning/graph?profile=${agent}`, undefined, agent)
    const ids = nodes.filter((n: any) => n.kind === 'memory').map((n: any) => n.id as string)
    return Promise.all(memory.map(async (card: any, i: number): Promise<Memory> => {
      const whole = card.body.length < CARD_LIMIT ? card.body : text((await this.hermes.http<any>('GET', `/api/learning/node?id=${encodeURIComponent(ids[i]!)}&profile=${agent}`, undefined, agent)).content) || card.body
      return { id: `n:${Buffer.from(ids[i]!).toString('base64url')}`, owner: agent, kind: card.source === 'profile' ? 'profile' : 'note', title: '', text: whole, source: '', taskId: null, author: agent, at: ms(card.timestamp), checkedAt: null, old: false }
    }))
  }
  private async pending(agent: string): Promise<any[]> { return (await this.hermes.http<any>('GET', `/api/memory/pending?profile=${agent}`, undefined, agent)).items ?? [] }
  private noteId(owner: string, id: string): string | null {
    if (!id.startsWith('n:')) return null
    const note = Buffer.from(id.slice(2), 'base64url').toString()
    if (owner === SHARED || !NOTE.test(note)) throw missing()
    return note
  }
  private async node(method: string, agent: string, body: object) {
    try { await this.hermes.http(method, `/api/learning/node?profile=${agent}`, body, agent) } catch (error) {
      if (error instanceof AppError && error.status === 400 && /not found|gone|no longer|stale/i.test(error.message)) throw outdated()
      throw error
    }
  }
  private limits(agent: string): { memory: number; user: number } {
    let settings = ''; try { settings = readFileSync(join(homeOf(this.hermes.home!, agent), 'config.yaml'), 'utf8') } catch { /* the defaults apply */ }
    const read = (name: string, fallback: number) => Number(new RegExp(`\\b${name}_char_limit:\\s*(\\d+)`).exec(settings)?.[1] ?? fallback)
    return { memory: read('memory', LIMITS.memory), user: read('user', LIMITS.user) }
  }

  // ---- The knowledge file ----

  /** The guard creates it. Without the guard there is none, and nothing is created here. */
  /** Everything an agent's history holds, and removing it when the agent is deleted. What the team already shares stays. */
  history(owner: string): unknown[] { return this.file()?.prepare(`SELECT * FROM entries WHERE ${OF_AGENT} ORDER BY id`).all(owner, SHARED, owner) ?? [] }
  forget(owner: string) { if (owner !== SHARED) this.file()?.prepare(`DELETE FROM entries WHERE ${OF_AGENT}`).run(owner, SHARED, owner); this.emit('changed') }
  private file(): Db | undefined {
    const path = this.hermes.home && join(this.hermes.home, 'workforce/knowledge.db')
    if (!path || !existsSync(path)) { this.shared?.db.close(); this.shared = undefined; return undefined }
    const inode = statSync(path).ino
    if (this.shared?.inode !== inode) { this.shared?.db.close(); this.shared = { db: new Database(path, { fileMustExist: true, timeout: 3000 }), inode } }
    return this.shared.db
  }
  private needFile(): Db { const db = this.file(); if (!db) throw new AppError('no_shared_knowledge', 409, 'There is no shared knowledge here: the workforce is not installed in this Hermes.'); return db }
  private entry(id: number): Entry | undefined { return this.file()?.prepare('SELECT * FROM entries WHERE id = ?').get(id) as Entry | undefined }
  private exact(owner: string, id: string): Entry {
    const number = /^k:(\d+)-/.exec(id)?.[1], e = number === undefined ? undefined : this.entry(Number(number))
    if (!e || e.owner !== owner || e.state === 'proposed') throw missing()
    if (entryId(e) !== id) throw outdated()
    return e
  }
  private decideShared(id: number, digest: string, accept: boolean) {
    const db = this.needFile()
    db.transaction(() => {
      const e = this.entry(id)
      if (e?.state !== 'proposed' || proposalDigest(e) !== digest) throw outdated()
      if (!accept) { db.prepare('DELETE FROM entries WHERE id = ?').run(id); return }
      if (e.replaces !== null && !db.prepare("UPDATE entries SET state = 'replaced' WHERE id = ? AND state = 'active'").run(e.replaces).changes) throw new AppError('memory_changed', 409, 'The fact this corrects has changed since. Refuse it, or correct the fact yourself.')
      db.prepare("UPDATE entries SET state = 'active', checked = ? WHERE id = ?").run(Date.now() / 1000, id)
    }).immediate()
  }
  /** Without the text: the timeline is not a second copy of the memory. */
  private noted(what: 'added' | 'changed' | 'removed' | 'accepted' | 'refused', owner: string, by?: string) {
    const words = { added: 'You added to', changed: 'You corrected', removed: 'You deleted from', accepted: 'You accepted a proposal for', refused: 'You refused a proposal for' }[what]
    this.activity.add({ key: `memory:${what}:${crypto.randomUUID()}`, kind: `memory.${what}`, text: `${words} ${owner === SHARED ? 'the shared knowledge' : `the memory of ${owner === TEAM.main ? 'Main Hermes' : owner}`}`, agentId: by ?? (owner === SHARED ? null : owner) })
    this.emit('changed')
  }
}
