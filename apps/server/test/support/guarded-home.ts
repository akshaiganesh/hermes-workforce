/** A Hermes home folder with the real guard files and database, and a stand-in for the gateway connection. For fast tests without Hermes. */
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GUARD_FOLDER, guardDigest, TEAM } from '../../src/security/files.ts'
import { TESTED_HERMES } from '../../src/hermes/version.ts'

export const SHIPPED = guardDigest(GUARD_FOLDER)!
export class GuardedHome {
  readonly path = mkdtempSync(join(tmpdir(), 'wf-home-'))
  constructor() {
    for (const agent of [TEAM.main, ...TEAM.specialists]) { mkdirSync(this.of(agent), { recursive: true }); this.install(agent); writeFileSync(join(this.of(agent), 'config.yaml'), 'a: 1\n') }
    this.database(); this.restart()
  }
  of(agent: string) { return agent === TEAM.main ? this.path : join(this.path, 'profiles', agent) }
  guard(agent: string) { return join(this.of(agent), 'plugins/workforce-guard') }
  install(agent: string) { cpSync(GUARD_FOLDER, this.guard(agent), { recursive: true }) }
  /** The database is made by the guard's own code, so both sides are tested against one schema. */
  database() {
    for (const end of ['', '-wal', '-shm']) rmSync(join(this.path, 'workforce/guard.db' + end), { force: true })
    execFileSync('python3', ['-B', '-c', 'import sys, pathlib; sys.path.insert(0, sys.argv[1]); from store import Store; Store(pathlib.Path(sys.argv[2])).close()', GUARD_FOLDER, join(this.path, 'workforce/guard.db')])
  }
  knowledge() { execFileSync('python3', ['-B', '-c', 'import sys, pathlib; sys.path.insert(0, sys.argv[1]); import knowledge; from store import Store; Store(pathlib.Path(sys.argv[2]), knowledge.SCHEMA).close()', GUARD_FOLDER, join(this.path, 'workforce/knowledge.db')]) }
  /** An agent the user made: its folder with the guard, as Hermes publishes it. */
  add(agent: string) { mkdirSync(this.of(agent), { recursive: true }); this.install(agent); mkdirSync(join(this.guard(agent), '__pycache__'), { recursive: true }); writeFileSync(join(this.of(agent), 'config.yaml'), 'a: 1\n') }
  /** A new gateway makes a new socket file. */
  restart() { rmSync(join(this.path, 'gateway.sock'), { force: true }); writeFileSync(join(this.path, 'gateway.sock'), '') }
  remove() { rmSync(this.path, { recursive: true, force: true }) }
}

export class FakeHermes extends EventEmitter {
  connected = true; codeSha: string | undefined = TESTED_HERMES; instanceId = 'i1'; calls: { method: string; params: any }[] = []
  /** Who the pretend guard reports on. */
  agents: string[] = [TEAM.main, ...TEAM.specialists]
  answer: (nonce: string) => any = nonce => ({ nonce, code: SHIPPED, pid: 1, started: 0, agents: Object.fromEntries(this.agents.map(a => [a, []])) })
  replies: Record<string, (params: any) => any> = {}
  constructor(readonly home: string) { super() }
  async request(method: string, params: any = {}) { this.calls.push({ method, params }); return this.replies[method]?.(params) ?? {} }
  async http(method: string, path: string, body?: any) {
    const health = /workforce-guard\/health\?nonce=(.*)$/.exec(path)
    if (health) return this.answer(health[1]!)
    this.calls.push({ method: `${method} ${path}`, params: body })
    const reply = Object.entries(this.replies).filter(([k]) => `${method} ${path}`.startsWith(k)).sort(([a], [b]) => b.length - a.length)[0]
    return reply ? reply[1](body) : {}
  }
  async plugin() { return Object.assign(new EventEmitter(), { terminate() {} }) }
  called(method: string) { return this.calls.filter(c => c.method.startsWith(method)) }
}
