import { appendFileSync, existsSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ActivityLog } from '../../src/activity.ts'
import { Agents } from '../../src/agents.ts'
import { Conversations } from '../../src/conversations.ts'
import { openDatabase, type Db } from '../../src/db.ts'
import { Decisions } from '../../src/decisions.ts'
import { Groups } from '../../src/groups.ts'
import { GUARD_FOLDER, guardDigest, TEAM } from '../../src/security/files.ts'
import { fingerprint, SecurityMonitor } from '../../src/security/monitor.ts'
import { Workforce } from '../../src/security/workforce.ts'
import { Tasks } from '../../src/tasks.ts'
import { FakeHermes, GuardedHome, SHIPPED } from '../support/guarded-home.ts'
import { until } from '../support/until.ts'

let home: GuardedHome, hermes: FakeHermes, db: Db, monitor: SecurityMonitor, guardDb: () => Database.Database, opened: Database.Database[]
beforeEach(() => {
  home = new GuardedHome(); hermes = new FakeHermes(home.path); db = openDatabase(':memory:'); monitor = new SecurityMonitor(hermes as any, db); opened = []
  guardDb = () => { const d = new Database(join(home.path, 'workforce/guard.db')); opened.push(d); return d }
})
afterEach(() => { monitor.stop(); for (const d of opened) d.close(); home.remove() })
const codes = async () => (await monitor.check()).problems.map(p => p.code)
const lease = () => guardDb().prepare("SELECT expires - unixepoch('subsec') AS left, code FROM lease").get() as { left: number; code: string } | undefined

test('the backend and the guard compute the same digest', () => {
  const python = execFileSync('python3', ['-B', '-c', `import re, sys, pathlib, hashlib
source = pathlib.Path(sys.argv[1], '__init__.py').read_text(); part = re.search(r'def code_digest.*?return whole.hexdigest\\(\\)', source, re.S)[0]
scope = {'FOLDER': pathlib.Path(sys.argv[1]), 'hashlib': hashlib}; exec(part, scope); print(scope['code_digest']())`, GUARD_FOLDER]).toString().trim()
  expect(SHIPPED).toBe(python)
})

test('a complete guard is healthy and gets a short lease', async () => {
  expect(await monitor.check()).toMatchObject({ healthy: true, problems: [] })
  expect(lease()).toMatchObject({ code: SHIPPED }); expect(lease()!.left).toBeLessThanOrEqual(20)
  await expect(monitor.require()).resolves.toBeUndefined()
})

const breakages: [string, string, () => void][] = [
  ['a changed guard file', 'guard_changed', () => { appendFileSync(join(home.guard('scout'), 'rules.py'), '\n# x\n'); home.restart() }],
  ['an extra guard file', 'guard_changed', () => { writeFileSync(join(home.guard('default'), 'extra.py'), ''); home.restart() }],
  ['a missing guard folder', 'guard_missing', () => rmSync(home.guard('writer'), { recursive: true })],
  ['a guard changed and put back while Hermes runs', 'restart_needed', () => { const f = join(home.guard('default'), 'rules.py'), old = readFileSync(f); writeFileSync(f, 'evil'); writeFileSync(f, old); utimesSync(f, 1, 1) }],
  ['a guard folder moved away and back while Hermes runs', 'restart_needed', () => { const g = home.guard('default'); renameSync(g, g + 'x'); renameSync(g + 'x', g) }],
  ['a guard Hermes did not load', 'guard_not_answering', () => { hermes.answer = () => { throw new Error('404') } }],
  ['old code still running', 'guard_outdated', () => { const a = hermes.answer; hermes.answer = n => ({ ...a(n), code: 'old' }) }],
  ['a recorded answer played back', 'guard_not_answering', () => { const a = hermes.answer; hermes.answer = () => a('earlier') }],
  ['a nonsense answer', 'guard_not_answering', () => { hermes.answer = () => null }],
  ['settings that disable the guard for one agent', 'unsafe_settings', () => { const a = hermes.answer; hermes.answer = n => { const r = a(n); r.agents.scout = ['the guard is not enabled']; return r } }],
  ['an agent the guard did not report on', 'unsafe_settings', () => { const a = hermes.answer; hermes.answer = n => { const r = a(n); delete r.agents.writer; return r } }],
  ['an updated Hermes', 'hermes_untested', () => { hermes.codeSha = 'new' }],
  ['a lost connection', 'hermes_disconnected', () => { hermes.connected = false }],
  ['missing records', 'records_missing', () => rmSync(join(home.path, 'workforce'), { recursive: true })],
]
test.each(breakages)('%s is noticed, the lease ends and work is refused', async (_, code, damage) => {
  await monitor.check(); damage()
  expect(await codes()).toContain(code)
  if (existsSync(join(home.path, 'workforce/guard.db'))) expect(lease()).toBeUndefined()
  await expect(monitor.require()).rejects.toMatchObject({ code: 'guard_unhealthy', status: 503 })
})
test('a gateway that hangs is unhealthy within seconds', async () => {
  monitor.stop(); monitor = new SecurityMonitor(hermes as any, db, { answerMs: 50 }); hermes.answer = () => new Promise(() => {})
  expect(await codes()).toContain('guard_not_answering')
})
test('file changes are noticed within about a second without waiting for the next full check', async () => {
  monitor.stop(); monitor = new SecurityMonitor(hermes as any, db, { everyMs: 60_000, watchMs: 100 }); monitor.start(); await until(() => monitor.state.healthy)
  const at = Date.now(); appendFileSync(join(home.guard('qualifier'), 'rules.py'), '#'); await until(() => !monitor.state.healthy); expect(Date.now() - at).toBeLessThan(1500)
})
test('records that cannot be written make the workforce unhealthy instead of breaking the check', async () => {
  await monitor.check(); const lock = guardDb(); lock.exec('BEGIN IMMEDIATE')
  expect(await codes()).toEqual(['records_missing']); expect(monitor.state.healthy).toBe(false); await expect(monitor.require()).rejects.toMatchObject({ code: 'guard_unhealthy' })
  lock.exec('ROLLBACK'); expect(await codes()).toEqual([])
})
test('after stopping, a lost connection is ignored: the database is already closed', async () => {
  await monitor.check(); monitor.stop(); db.close(); hermes.connected = false
  await expect(monitor.check()).resolves.toBeDefined(); expect(hermes.listenerCount('state')).toBe(1)
})
test('the backend never creates anything in a Hermes home without the guard', async () => {
  rmSync(join(home.path, 'workforce'), { recursive: true }); await monitor.check(); expect(existsSync(join(home.path, 'workforce'))).toBe(false)
})
test('the audit is copied, survives deletion, and a reset is recorded and closes old workforce chats', async () => {
  await monitor.check(); monitor.addChat('default', 'chat-1'); expect(guardDb().prepare('SELECT * FROM chats').all()).toEqual([{ session: 'chat-1' }])
  guardDb().prepare("INSERT INTO audit(at, agent, surface, session, tool, decision, reason) VALUES(1, 'scout', 'board', 's', 'terminal', 'block', 'no')").run()
  await monitor.check(); for (const d of opened.splice(0)) d.close(); home.database(); await monitor.check()
  const kinds = monitor.audit({ limit: 50 }).items.map(i => `${i.decision}:${i.tool}`)
  expect(kinds).toContain('block:terminal'); expect(kinds).toContain('incident:'); expect(monitor.isWorkforceChat('chat-1')).toBe(false); expect(guardDb().prepare('SELECT * FROM chats').all()).toEqual([])
})
test('an audit that went backwards is recorded', async () => {
  const add = () => guardDb().prepare("INSERT INTO audit(at, agent, tool, decision) VALUES(unixepoch(), 'scout', 't', 'block')").run()
  add(); add(); await monitor.check(); guardDb().prepare('DELETE FROM audit').run(); await monitor.check()
  expect(monitor.audit({ limit: 50 }).items.some(i => i.decision === 'incident' && /removed/.test(i.reason))).toBe(true)
})
test('old audit entries the guard tidies away are not reported as removed', async () => {
  guardDb().prepare("INSERT INTO audit(at, agent, tool, decision) VALUES(1, 'scout', 't', 'block')").run(); await monitor.check()
  guardDb().prepare('DELETE FROM audit').run(); await monitor.check(); expect(monitor.audit({ limit: 50 }).items.filter(i => i.decision === 'incident')).toEqual([])
})
test('approvals this app did not give are removed from the shared records and reported', async () => {
  await monitor.check(); monitor.addChat('default', 'mine'); monitor.authorise({ id: 't_1', title: 'a', body: '', assigneeId: 'scout' }); const own = guardDb().prepare('SELECT * FROM tasks').all()
  guardDb().prepare("INSERT INTO tasks VALUES('t_forged', 'x')").run(); guardDb().prepare("INSERT INTO chats VALUES('forged')").run(); await monitor.check()
  expect(guardDb().prepare('SELECT * FROM tasks').all()).toEqual(own); expect(guardDb().prepare('SELECT session FROM chats').all()).toEqual([{ session: 'mine' }])
  guardDb().prepare("UPDATE tasks SET fingerprint = 'other'").run(); await monitor.check(); expect(guardDb().prepare('SELECT * FROM tasks').all()).toEqual([])
  const reasons = monitor.audit({ limit: 50, decision: 'incident' }).items.map(i => i.reason); expect(reasons).toHaveLength(3); expect(reasons.join()).toContain('t_forged')
})

// ---- The team: three agents that are always there, and those the user makes ----

const ANALYST = { id: 'analyst', web: false, todo: true, memory: true, result: 'findings', active: true, role: 'checks prices' } as const
const join_ = (more: object = {}) => { home.add('analyst'); hermes.agents.push('analyst'); monitor.setMember({ ...ANALYST, ...more }) }
test('an agent the user made is covered by the same check, without a restart', async () => {
  await monitor.check(); join_(); expect(await monitor.check()).toMatchObject({ healthy: true, problems: [] }); expect(monitor.members().map(m => [m.id, m.builtIn, m.active])).toEqual([['scout', true, true], ['qualifier', true, true], ['writer', true, true], ['analyst', false, true]])
  expect(guardDb().prepare("SELECT * FROM team WHERE id = 'analyst'").get()).toEqual({ id: 'analyst', web: 0, todo: 1, memory: 1, result: 'findings', active: 1, role: 'checks prices' }); expect(() => monitor.requireAgents(['default', 'analyst'])).not.toThrow(); expect(() => monitor.requireAgents(['analyst'], 'specialists')).not.toThrow()
  hermes.agents.pop(); expect(await codes()).toContain('unsafe_settings')
})
test('its guard may not change after it was made', async () => {
  await monitor.check(); join_(); const f = join(home.guard('analyst'), 'rules.py'), old = readFileSync(f); writeFileSync(f, 'evil'); expect(await codes()).toContain('guard_changed'); writeFileSync(f, old); expect(await codes()).toContain('restart_needed'); home.restart(); expect(await codes()).toEqual([])
})
test('a Hermes process that loaded other guard code for an agent is noticed', async () => {
  const load = (at: number, code: string) => guardDb().prepare("INSERT OR REPLACE INTO loads VALUES(1, 'scout', ?, ?)").run(code, at); hermes.answer = n => ({ nonce: n, code: SHIPPED, pid: 1, started: 100, agents: Object.fromEntries(hermes.agents.map(a => [a, []])) })
  load(200, 'other'); expect(await codes()).toContain('guard_outdated'); load(200, SHIPPED); expect(await codes()).toEqual([]); load(50, 'other'); expect(await codes()).toEqual([])
})
test('permissions written into the shared list by anything else are put back and reported', async () => {
  await monitor.check(); join_(); await monitor.check(); const team = () => guardDb().prepare('SELECT id, web, active FROM team ORDER BY id').all()
  guardDb().prepare("UPDATE team SET web = 1 WHERE id = 'analyst'").run(); guardDb().prepare("INSERT INTO team VALUES('evil', 1, 1, 1, 'leads', 1, '')").run(); await monitor.check(); expect(team()).toEqual([{ id: 'analyst', web: 0, active: 1 }])
  guardDb().prepare('DELETE FROM team').run(); await monitor.check(); expect(team()).toEqual([{ id: 'analyst', web: 0, active: 1 }])
  const reasons = monitor.audit({ limit: 50, decision: 'incident' }).items.map(i => i.reason).join(); expect(reasons).toContain('analyst'); expect(reasons).toContain('evil')
  for (const d of opened.splice(0)) d.close(); home.database(); await monitor.check(); expect(team()).toEqual([{ id: 'analyst', web: 0, active: 1 }])
})
test('an agent that is switched off gets no work and joins no group; the first three can only be switched, not changed', async () => {
  await monitor.check(); join_({ active: false }); expect(() => monitor.requireAgents(['analyst'], 'specialists')).toThrow(/switched off/); expect(() => monitor.requireAgents(['default', 'analyst'])).toThrow(/switched off/)
  monitor.setMember({ ...ANALYST, id: 'writer', web: true, result: 'leads', active: false }); expect(monitor.members().find(m => m.id === 'writer')).toMatchObject({ web: false, result: 'drafts', active: false }); expect(() => monitor.requireAgents(['writer'], 'specialists')).toThrow(/switched off/)
  monitor.dropMember('analyst'); expect(monitor.members().map(m => m.id)).toEqual(['scout', 'qualifier', 'writer']); expect(guardDb().prepare("SELECT 1 FROM team WHERE id = 'analyst'").get()).toBeUndefined()
})

// ---- The gates in front of groups, tasks and chats ----

const services = () => {
  hermes.replies['profiles.list'] = () => ({ profiles: [...TEAM.specialists, 'default', 'other'].map(name => ({ name })) })
  const activity = new ActivityLog(db), agents = new Agents(hermes as any), decisions = new Decisions(activity, db, monitor)
  return { activity, decisions, groups: new Groups(hermes as any, agents, decisions, activity, db, monitor), tasks: new Tasks(hermes as any, agents, activity, db, monitor), chats: new Conversations(hermes as any, agents, decisions, activity, monitor) }
}
const broken = () => { hermes.answer = () => { throw new Error('gone') } }

test('groups: nothing is created or sent while the guard is unwell, and stopping still works', async () => {
  const { groups } = services(); hermes.replies['groups.state'] = () => ({ room: { room_id: 'g', members: [{ profile: 'scout' }] }, driver_status: { working: true } }); hermes.replies['groups.list'] = () => ({ rooms: [{ room_id: 'g', members: [] }] })
  broken()
  await expect(groups.create({ requestId: 'request-1', name: 'G', purpose: '', agentIds: ['default', 'scout'] })).rejects.toMatchObject({ code: 'guard_unhealthy' }); await expect(groups.send('g', { requestId: 'request-2', text: 'hi' })).rejects.toMatchObject({ code: 'guard_unhealthy' })
  expect(hermes.called('groups.create')).toEqual([]); expect(hermes.called('groups.send')).toEqual([])
  await groups.stopWork('g'); expect(hermes.called('groups.stop')).toHaveLength(1)
})
test('groups: refused at once while Hermes hangs, without asking it anything first', async () => {
  const { groups } = services(); broken(); hermes.request = () => new Promise(() => {}) as any
  await expect(groups.send('g', { requestId: 'request-1', text: 'hi' })).rejects.toMatchObject({ code: 'guard_unhealthy' }); await expect(groups.create({ requestId: 'request-2', name: 'G', purpose: '', agentIds: ['default', 'scout'] })).rejects.toMatchObject({ code: 'guard_unhealthy' })
}, 2000)
test('groups: agents without the guard cannot join or be written to', async () => {
  const { groups } = services(); await expect(groups.create({ requestId: 'request-1', name: 'G', purpose: '', agentIds: ['default', 'other'] })).rejects.toMatchObject({ code: 'agent_not_guarded' })
  hermes.replies['groups.state'] = () => ({ room: { room_id: 'g', members: [{ profile: 'other' }] } }); await expect(groups.send('g', { requestId: 'request-2', text: 'hi' })).rejects.toMatchObject({ code: 'agent_not_guarded' })
})
test('groups: an approval needs a healthy guard, a refusal does not', async () => {
  const { groups, decisions } = services(); const action = { kind: 'approval', member_id: 'scout', task_id: 't', request_id: 'r', approval: { prompt_id: 'p', command: 'x', choices: ['once', 'deny'] } }
  hermes.replies['groups.state'] = () => ({ room: { room_id: 'g', members: [] }, driver_status: { pending_actions: [action] } }); hermes.replies['groups.log'] = () => ({ events: [] }); hermes.replies['groups.approve'] = () => ({ result: { status: 'resolved' } })
  await groups.state('g'); const [d] = decisions.list(); broken()
  await expect(decisions.answer(d!.id, { digest: d!.digest, choice: 'once' }, DEVICE)).rejects.toMatchObject({ code: 'guard_unhealthy' }); expect(hermes.called('groups.approve')).toEqual([])
  await decisions.answer(d!.id, { digest: d!.digest, choice: 'deny' }, DEVICE); expect(hermes.called('groups.approve')).toHaveLength(1)
})
const BOARD = '/api/plugins/kanban/tasks', DEVICE = { id: 'd', name: 'Phone' }
test('tasks: refused while the guard is unwell; otherwise authorised before an agent is named', async () => {
  const { tasks } = services(); let assignee: string | null = null; const row = () => ({ task: { id: 't_1', title: 'Find', body: 'x', status: 'ready', assignee } })
  hermes.replies['POST ' + BOARD] = b => { expect(b.assignee).toBeNull(); return row() }
  hermes.replies['GET ' + BOARD] = row
  hermes.replies['PATCH ' + BOARD] = b => { expect(guardDb().prepare('SELECT * FROM tasks').all()).toEqual([{ id: 't_1', fingerprint: fingerprint('Find', 'x', 'scout') }]); assignee = b.assignee; return row() }
  expect(await tasks.create('request-1', { title: 'Find', body: 'x', assigneeId: 'scout' })).toMatchObject({ assigneeId: 'scout' })
  await expect(tasks.create('request-2', { title: 'x', assigneeId: 'other' })).rejects.toMatchObject({ code: 'agent_not_guarded' }); await expect(tasks.create('request-3', { title: 'x', assigneeId: 'default' })).rejects.toMatchObject({ code: 'agent_not_guarded' })
  broken(); hermes.calls = []
  for (const go of [() => tasks.create('request-4', { title: 'x' }), () => tasks.edit('t_1', { title: 'y' }), () => tasks.startTask('t_1', 'any'), () => tasks.comment('t_1', 'hi')]) await expect(go()).rejects.toMatchObject({ code: 'guard_unhealthy' })
  expect(hermes.calls.filter(c => !c.method.startsWith('GET') && c.method.includes('kanban'))).toEqual([]); await tasks.stopTask('t_1'); expect(hermes.called('PATCH')).toHaveLength(1)
})
test('a chat for the team has all the tools of any other chat and those of the team, and is refused while the guard is unwell; specialists keep ordinary chats', async () => {
  const { chats } = services(); hermes.replies['toolsets.list'] = () => ({ toolsets: [{ name: 'terminal', enabled: true }, { name: 'web', enabled: true }, { name: 'rl', enabled: false }, { name: 'memory', enabled: true }] })
  hermes.replies['session.create'] = () => ({ session_id: 'c1' }); hermes.replies['session.resume'] = () => ({ prompts: [], pending: [], replay_epoch: 'e', last_sequence: 0, running: false }); hermes.replies['session.list'] = () => ({ sessions: [] })
  expect(await chats.create('default', 'request-1', { workforce: true })).toMatchObject({ workforce: true, readOnly: null }); const sent = hermes.called('session.create')[0]!.params; expect(sent.toolsets).toEqual(['terminal', 'web', 'memory', 'kanban', 'workforce']); expect(sent).not.toHaveProperty('ignore_rules')
  broken(); await expect(chats.send('default', 'c1', { requestId: 'request-3', text: 'x', images: [] })).rejects.toMatchObject({ code: 'guard_unhealthy' }); await expect(chats.create('default', 'request-4', { workforce: true })).rejects.toMatchObject({ code: 'guard_unhealthy' })
  hermes.replies['session.create'] = () => ({ session_id: 'c2' }); await chats.create('scout', 'request-5'); await chats.send('scout', 'c2', { requestId: 'request-6', text: 'x', images: [] }); expect(hermes.called('session.create').at(-1)!.params).not.toHaveProperty('toolsets'); expect(hermes.called('session.create').at(-1)!.params).toMatchObject({ cwd: join(home.path, 'profiles/scout'), cwd_explicit: true }); expect(hermes.called('prompt.submit')).toHaveLength(1)
})
test('an ordinary chat with Main Hermes keeps all its tools, with a healthy guard or without, and one from Telegram can be continued here', async () => {
  const { chats } = services(); hermes.replies['session.create'] = () => ({ session_id: 'c1' }); hermes.replies['session.resume'] = () => ({ prompts: [], pending: [], replay_epoch: 'e', last_sequence: 0, running: false }); hermes.replies['session.list'] = () => ({ sessions: [] }); await monitor.check()
  expect(await chats.create('default', 'request-1')).toMatchObject({ workforce: false, readOnly: null }); const sent = hermes.called('session.create')[0]!.params; expect(sent).not.toHaveProperty('toolsets'); expect(sent).not.toHaveProperty('cwd'); expect(monitor.chat('c1')).toBeUndefined()
  expect((await chats.state('default', 'tg')).readOnly).toBeNull(); await chats.send('default', 'tg', { requestId: 'request-2', text: 'x', images: [] })
  broken(); await chats.send('default', 'c1', { requestId: 'request-3', text: 'x', images: [] }); expect(hermes.called('prompt.submit')).toHaveLength(2)
})
test('only Main Hermes can have a chat for the team', async () => {
  const { chats } = services(); await monitor.check(); await expect(chats.create('scout', 'request-1', { workforce: true })).rejects.toMatchObject({ code: 'not_the_leader', status: 400 }); expect(hermes.called('session.create')).toEqual([])
})
test('a Hermes that never had the guard: chats keep their normal tools', async () => {
  const bare = new FakeHermes('/nowhere'); bare.replies['profiles.list'] = () => ({ profiles: [{ name: 'default' }] }); bare.replies['session.create'] = () => ({ session_id: 'c1' }); bare.replies['session.resume'] = () => ({ prompts: [], pending: [], replay_epoch: 'e', last_sequence: 0, running: false })
  const own = openDatabase(':memory:'), m = new SecurityMonitor(bare as any, own), activity = new ActivityLog(own), chats = new Conversations(bare as any, new Agents(bare as any), new Decisions(activity, own, m), activity, m); await m.check(); expect(m.state).toMatchObject({ healthy: false, installed: false })
  expect(await chats.create('default', 'request-1')).toMatchObject({ workforce: false, readOnly: null }); await chats.send('default', 'c1', { requestId: 'request-2', text: 'x', images: [] }); expect(bare.called('session.create')[0]!.params).not.toHaveProperty('toolsets'); m.stop()
})
test('a workforce chat closed after a reset cannot be used as an ordinary chat', async () => {
  const { chats } = services(); await monitor.check(); monitor.addChat('default', 'c1'); for (const d of opened.splice(0)) d.close(); home.database(); await monitor.check()
  await expect(chats.send('default', 'c1', { requestId: 'request-1', text: 'x', images: [] })).rejects.toMatchObject({ code: 'chat_closed', status: 409 }); expect(hermes.called('prompt.submit')).toEqual([])
})
test('a finished task says whether the guard accepted its result, and "not known yet" just after finishing', async () => {
  const { tasks } = services(); await monitor.check(); const now = Date.now() / 1000; board([row('t_1', { status: 'done', completed_at: now }), row('t_2', { status: 'done', completed_at: now - 60 }), row('t_3', { status: 'running' })])
  const checked = async (id: string) => (await tasks.get(id)).resultChecked
  expect(await checked('t_1')).toBeNull(); expect(await checked('t_2')).toBe(false); expect(await checked('t_3')).toBeNull()
  guardDb().prepare("INSERT INTO handoffs VALUES('t_1', 'x', 1)").run(); expect(await checked('t_1')).toBe(true)
})

// ---- Releasing and stopping work ----

const board = (rows: any[]) => { hermes.replies['GET /api/plugins/kanban/board'] = () => ({ columns: [{ name: 'x', tasks: rows }] }); hermes.replies['GET ' + BOARD] = () => ({}); for (const r of rows) hermes.replies[`GET ${BOARD}/${r.id}`] = () => ({ task: r, links: { parents: r.parents ?? [], children: [] }, comments: [], events: [], runs: r.runs ?? [] }) }
const row = (id: string, more = {}) => ({ id, title: 'Find', body: 'x', assignee: 'scout', status: 'triage', session_id: 'chat-1', ...more })
const crew = () => { const s = services(); return { ...s, crew: new Workforce(monitor, s.tasks, s.groups, s.chats, s.activity, { proofMs: 100 }) } }
const moves = () => hermes.called('PATCH').map(c => `${c.method.split('/').at(-1)}:${c.params.status}`)

test('tasks from anywhere else stay on hold, approved or not, and nothing is released while the guard is unwell', async () => {
  const c = crew(); await monitor.check(); board([row('t_1', { session_id: 'someone-else' }), row('t_2', { session_id: null })]); for (const id of ['t_1', 't_2']) monitor.authorise({ id, title: 'Find', body: 'x', assigneeId: 'scout' }); await c.crew.releaseWaiting(); expect(moves()).toEqual([])
  monitor.addChat('default', 'chat-1'); board([row('t_3')]); monitor.authorise({ id: 't_3', title: 'Find', body: 'x', assigneeId: 'scout' }); broken(); await monitor.check(); await c.crew.releaseWaiting(); expect(moves()).toEqual([])
})
test('when health is lost, running tasks, groups and workforce chats are stopped', async () => {
  const c = crew(); hermes.replies['session.resume'] = () => ({ prompts: [], pending: [], replay_epoch: 'e', last_sequence: 0, running: true, execution_generation: 1 }); hermes.replies['session.events.since'] = () => ({ events: [] })
  hermes.replies['groups.list'] = () => ({ rooms: [{ room_id: 'g', members: [] }], next_offset: null }); hermes.replies['groups.state'] = () => ({ room: { room_id: 'g', members: [] }, driver_status: { working: true } })
  hermes.replies['session.list'] = () => ({ sessions: [{ session_id: 'chat-1', running: true, source: 'gui' }, { session_id: 'telegram', running: true, source: 'telegram' }] }); await monitor.check(); monitor.addChat('default', 'chat-1'); board([row('t_1', { status: 'running' }), row('t_2', { status: 'ready' }), row('t_3', { status: 'done' })]); broken(); await monitor.check()
  await until(() => hermes.called('groups.stop').length && hermes.called('session.interrupt').length && moves().length >= 2, 3000); expect(moves().sort()).toEqual(['t_1:blocked', 't_2:blocked'])
})
test('a worker that does not prove its guard is stopped, and the workforce pauses until Hermes restarts', async () => {
  const c = crew(); await monitor.check(); const now = Date.now() / 1000; board([row('t_1', { status: 'running', runs: [{ id: 7, status: 'running', started_at: now }] })])
  await c.crew.proveWorker('t_1'); expect(new Set(moves())).toEqual(new Set(['t_1:blocked'])); expect(await codes()).toContain('worker_unguarded'); hermes.instanceId = 'i2'; expect(await codes()).toEqual([])
})
test('a worker with a matching record keeps running', async () => {
  const c = crew(); await monitor.check(); board([row('t_1', { status: 'running', runs: [{ id: 7, status: 'running' }] })]); guardDb().prepare("INSERT INTO runs(run, task, agent, code, started) VALUES('7', 't_1', 'scout', ?, 1)").run(SHIPPED)
  await c.crew.proveWorker('t_1'); expect(moves()).toEqual([])
})
