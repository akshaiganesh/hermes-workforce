import { execFileSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { stringify } from 'yaml'
import { buildServer, type WorkforceServer } from '../../src/server.ts'
import { ApiClient, id } from '../support/app.ts'
import { FakeHermes, GuardedHome } from '../support/guarded-home.ts'
import { until } from '../support/until.ts'

/** The real server on a real guard folder, with a stand-in for Hermes. What each part does is tested with that part; this tests the way in. */
let home: GuardedHome, hermes: FakeHermes & { start(): void; stop(): void }, server: WorkforceServer, api: ApiClient
const BOARD = '/api/plugins/kanban', rows = new Map<string, any>()
/** What Hermes's own commands do to the files. */
const run = async (args: string[]) => {
  const key = args.slice(0, 2).join(' '), profiles = join(home.path, 'profiles')
  if (key === 'profile import') { execFileSync('tar', ['-xzf', args[2]!, '-C', profiles]); hermes.agents.push(args[4]!) }
  if (key === 'profile export') writeFileSync(args[4]!, 'archive')
  if (key === 'profile delete') { rmSync(join(profiles, args[2]!), { recursive: true }); hermes.agents = hermes.agents.filter(a => a !== args[2]) }
  if (key === 'config set') writeFileSync(join(home.path, 'config.yaml'), stringify({ model: { default: 'model-a' }, kanban: { dispatch_profiles: JSON.parse(args[3]!) } }))
  return ''
}
beforeEach(async () => {
  rows.clear(); home = new GuardedHome(); home.knowledge(); hermes = Object.assign(new FakeHermes(home.path), { start(this: FakeHermes) { this.emit('state', 'connected') }, stop() {} }) as any
  let next = 0; const r = hermes.replies
  r['profiles.list'] = () => ({ profiles: hermes.agents.map(name => ({ name, is_default: name === 'default' })) }); r['session.create'] = () => ({ session_id: `chat-${++next}` }); r['session.list'] = () => ({ sessions: [] }); r['groups.list'] = () => ({ rooms: [], next_offset: null })
  r['session.resume'] = () => ({ prompts: [], pending: [], replay_epoch: 'e', last_sequence: 0, running: false }); r[`GET ${BOARD}/board`] = () => ({ latest_event_id: 0, columns: [{ tasks: [...rows.values()] }] })
  r['GET /api/sessions'] = () => ({ sessions: [], total: 0 })
  server = await buildServer({ host: '127.0.0.1', port: 0, dataDir: ':memory:', hermesBin: '/bin/false', origins: ['https://workforce.test'], logLevel: 'silent', plans: 'ask', browser: null }, { hermes: hermes as any, run })
  api = new ApiClient(await server.listen()); api.token = (await api.post('/api/pair', { code: server.auth.createCode(), name: 'Phone' })).token
  await until(() => server.monitor.state.healthy)
})
afterEach(async () => { await server.close(); home.remove() })
const task = (name: string, more: object = {}) => {
  const row: any = { id: name, title: 'Find', body: 'x', assignee: 'scout', status: 'triage', session_id: 'chat-1', created_at: 1000 + rows.size, ...more }; rows.set(name, row)
  hermes.replies[`GET ${BOARD}/tasks/${name}`] = () => ({ task: row, links: { parents: [], children: [] }, link_tasks: [], comments: [], events: [], runs: [] }); hermes.replies[`PATCH ${BOARD}/tasks/${name}`] = (b: any) => { for (const [k, v] of Object.entries(b)) if (v !== undefined) row[k] = v; return { task: row } }
}
const room = (more: object = {}) => ({ room_id: 'g', name: 'Team', members: ['default', 'scout'].map(profile => ({ profile, member_id: profile })), created_at: 1, updated_at: 1, revision: 1, latest_seq: 0, ...more })

test('agents with their status; a chat with Main Hermes is ordinary unless it is for the team', async () => {
  expect((await api.get('/api/agents')).agents.map((a: any) => [a.id, a.status])).toEqual([['default', 'available'], ['scout', 'available'], ['qualifier', 'available'], ['writer', 'available']])
  expect(await api.post('/api/agents/default/conversations', { requestId: id() })).toMatchObject({ workforce: false, readOnly: null }); expect(await api.post('/api/agents/default/conversations', { requestId: id(), workforce: true })).toMatchObject({ workforce: true, readOnly: null }); expect(await api.get('/api/agents/default/conversations?archived=true')).toEqual({ conversations: [], older: null })
})
test('agents of the user: options, make once, look, change, switch, delete; everyone hears it; nothing beyond the form is taken', async () => {
  hermes.replies['model.options'] = () => ({ model: 'model-a', providers: [{ is_current: true, authenticated: true, models: ['model-a'] }] }); expect(await api.get('/api/agents/options')).toMatchObject({ canCreate: true, models: ['model-a'] })
  const socket = await api.socket(), requestId = id(), body = { requestId, name: 'Analyst', role: 'Checks prices', instructions: 'Compare.', model: null, web: false, todo: true, memory: true, result: 'findings', maxSteps: 20, enabled: true }
  for (const extra of [{ terminal: true }, { toolsets: ['terminal'] }, { maxSteps: 500 }, { result: 'files' }]) await expect(api.post('/api/agents', { ...body, ...extra })).rejects.toMatchObject({ status: 400 })
  const made = await api.post('/api/agents', body); expect(made).toMatchObject({ id: 'analyst', enabled: true }); expect(await api.post('/api/agents', body)).toEqual(made); expect((await api.get('/api/agents')).agents.at(-1)).toMatchObject({ id: 'analyst', kind: 'custom', status: 'available' })
  await until(() => socket.events.some(e => e.type === 'agents.changed' && e.agents.some(a => a.id === 'analyst'))); const now = await api.get('/api/agents/analyst/setup'); expect(await api.patch('/api/agents/analyst', { digest: now.digest, role: 'Compares' })).toMatchObject({ role: 'Compares' })
  await expect(api.patch('/api/agents/analyst', { digest: now.digest, role: 'x' })).rejects.toMatchObject({ code: 'agent_changed' }); await expect(api.patch('/api/agents/analyst', { digest: now.digest, terminal: true })).rejects.toMatchObject({ status: 400 })
  expect(await api.post('/api/agents/analyst/enabled', { enabled: false })).toMatchObject({ enabled: false }); expect((await api.get('/api/agents')).agents.at(-1)).toMatchObject({ status: 'disabled' }); await api.delete('/api/agents/analyst'); await expect(api.get('/api/agents/analyst/setup')).rejects.toMatchObject({ status: 404 })
  expect((await api.get('/api/activity?type=agents')).items.map((i: any) => i.kind)).toEqual(['agent.deleted', 'agent.disabled', 'agent.changed', 'agent.created']); api.token = ''; await expect(api.post('/api/agents', body)).rejects.toMatchObject({ status: 401 })
}, 15_000)
test('a goal: created once, planned, approved with the fingerprint, listed', async () => {
  const requestId = id(), goal = await api.post('/api/goals', { requestId, text: 'Find clinics' }); expect(goal).toMatchObject({ id: 'chat-1', plan: null }); task('t_1')
  await new Promise(r => setTimeout(r, 2100)); const { plan } = await api.get('/api/goals/chat-1'); expect(plan.tasks).toMatchObject([{ id: 't_1', body: 'x' }]); await expect(api.post('/api/goals/chat-1/approve', { digest: 'other' })).rejects.toMatchObject({ status: 409, code: 'plan_changed' }); await expect(api.post('/api/goals/chat-1/approve', {})).rejects.toMatchObject({ status: 400 })
  expect(await api.post('/api/goals/chat-1/approve', { digest: plan.digest })).toMatchObject({ plan: null, tasks: [{ state: 'ready' }] }); expect((await api.get('/api/goals')).goals).toMatchObject([{ id: 'chat-1', goal: 'Find clinics', total: 1 }])
}, 15_000)
test('tasks: starting needs the fingerprint of what was shown; archive; the result of a draft is remembered', async () => {
  task('t_1', { status: 'blocked', session_id: null }); await expect(api.post('/api/tasks/t_1/start', {})).rejects.toMatchObject({ status: 400 }); await expect(api.post('/api/tasks/t_1/start', { digest: 'old' })).rejects.toMatchObject({ code: 'task_changed' })
  const { digest } = await api.get('/api/tasks/t_1'); expect(await api.post('/api/tasks/t_1/start', { digest })).toMatchObject({ state: 'ready' }); expect(await api.post('/api/tasks/t_1/archive')).toMatchObject({ state: 'archived' }); expect((await api.get('/api/tasks?archived=true')).tasks).toHaveLength(1)
  await api.post('/api/tasks/t_1/outcomes', { name: 'Clinic A', text: 'replied' }); expect((await api.get('/api/memories/writer?kind=outcome')).memories).toMatchObject([{ title: 'Clinic A', text: 'replied' }])
})
test('decisions: open ones, an answer bound to what was shown, and the history with the device', async () => {
  hermes.replies['groups.state'] = () => ({ room: room(), driver_status: { working: true, pending_actions: [{ kind: 'approval', member_id: 'scout', task_id: 't', request_id: 'r', approval: { prompt_id: 'p', command: 'ls', choices: ['once', 'session', 'deny'] } }] } }); hermes.replies['groups.log'] = () => ({ events: [] })
  hermes.replies['groups.approve'] = () => ({ result: { status: 'resolved' } }); const { decisions: [d] } = await api.get('/api/groups/g'); expect(d).toMatchObject({ choices: ['once', 'deny'], state: 'pending' }); await expect(api.post(`/api/decisions/${d.id}`, { choice: 'once' })).rejects.toMatchObject({ status: 400 })
  await expect(api.post(`/api/decisions/${d.id}`, { digest: 'x', choice: 'once' })).rejects.toMatchObject({ code: 'decision_changed' }); await api.post(`/api/decisions/${d.id}`, { digest: d.digest, choice: 'once' }); expect((await api.get('/api/decisions')).decisions).toEqual([])
  expect(await api.get('/api/decisions/history')).toMatchObject({ decisions: [{ state: 'approved', answer: 'once', answeredBy: 'Phone' }], before: null }); expect((await api.get('/api/activity?type=approvals')).items.map((i: any) => i.kind)).toEqual(['approval.approved', 'approval.asked'])
})
test('groups: create with a purpose, topics, change, conclude, continue, drop, disband', async () => {
  let made: any; const r = hermes.replies; r['groups.create'] = p => { made = p; return { room: room() } }; r['groups.state'] = () => ({ room: room(), context: { purpose: 'Plan', routing: 'lead', lead_member_id: 'default' }, driver_status: {} }); r['groups.log'] = () => ({ events: [] })
  expect(await api.post('/api/groups', { requestId: id(), name: 'Team', purpose: 'Plan', agentIds: ['default', 'scout'] })).toMatchObject({ purpose: 'Plan', leadAgentId: 'default' }); expect(made.name).toBe('Team')
  const { topicId } = await api.post('/api/groups/g/messages', { requestId: id(), text: 'Which niche?' }); expect((await api.get('/api/groups/g')).topics).toMatchObject([{ id: topicId, title: 'Which niche?' }]); await api.post('/api/groups/g/messages', { requestId: id(), text: 'more', topicId }); await api.post(`/api/groups/g/topics/${topicId}/conclude`, { requestId: id() })
  expect(hermes.called('groups.send')).toHaveLength(3); expect((await api.get(`/api/groups/g/messages?topicId=${topicId}`)).messages).toEqual([]); await api.patch('/api/groups/g', { requestId: id(), name: 'New' }); expect(hermes.called('groups.rename')).toHaveLength(1)
  await expect(api.post('/api/groups/g/continue')).rejects.toMatchObject({ code: 'not_paused' }); await api.post('/api/groups/g/drop'); await api.call('DELETE', `/api/groups/g?requestId=${id()}`); expect(hermes.called('groups.disband')).toHaveLength(1)
})
test('memory: places, shared facts once per request, correct, confirm, delete, proposals', async () => {
  expect((await api.get('/api/memories')).places.map((p: any) => p.owner)).toEqual(['default', 'scout', 'qualifier', 'writer', 'shared']); const body = { requestId: id(), kind: 'fact', title: 'Area', text: 'Kochi' }
  const saved = await api.post('/api/memories/shared', body); expect(await api.post('/api/memories/shared', body)).toEqual(saved); expect((await api.get('/api/memories/shared')).memories).toHaveLength(1)
  await api.patch(`/api/memories/shared/${encodeURIComponent(saved.id)}`, { text: 'Kochi and Thrissur' }); await expect(api.patch(`/api/memories/shared/${encodeURIComponent(saved.id)}`, { text: 'x' })).rejects.toMatchObject({ status: 409 }); const [now] = (await api.get('/api/memories/shared?search=thrissur')).memories
  await api.post(`/api/memories/shared/${encodeURIComponent(now.id)}/confirm`); await api.delete(`/api/memories/shared/${encodeURIComponent(now.id)}`); expect((await api.get('/api/memories/shared')).memories).toEqual([]); await expect(api.get('/api/memories/nobody')).rejects.toMatchObject({ status: 404 })
  expect(await api.get('/api/memory-proposals')).toEqual({ proposals: [] }); expect(await api.post('/api/memory-proposals', { accept: true, items: [{ id: 'k:9', digest: 'x' }] })).toMatchObject({ done: 0, failed: [{ id: 'k:9' }] })
})
test('stop and resume the workforce; everyone hears it, and work is refused meanwhile', async () => {
  const socket = await api.socket(); expect(await api.post('/api/workforce/stop')).toMatchObject({ healthy: false, problems: [{ code: 'stopped_by_user' }] }); await until(() => socket.events.find(e => e.type === 'security' && e.state.stoppedAt !== null)); await until(() => socket.events.find(e => e.type === 'agents.changed' && e.agents.some(a => a.status === 'chat_only')))
  await expect(api.post('/api/goals', { requestId: id(), text: 'x' })).rejects.toMatchObject({ status: 503, code: 'guard_unhealthy' }); expect(await api.post('/api/workforce/resume')).toMatchObject({ healthy: true, stoppedAt: null }); expect((await api.get('/api/activity?type=security')).items.map((i: any) => i.kind)).toEqual(['workforce.resumed', 'workforce.stopped'])
})
test('a decision still marked as waiting from before a restart is closed once Hermes was asked', async () => {
  server.db.prepare("INSERT INTO decisions (id, body, state, asked_at) VALUES ('old', ?, 'pending', 1)").run(JSON.stringify({ id: 'old', kind: 'approval', agentId: 'scout', conversationId: null, groupId: null, taskId: null, digest: 'd', tool: 'terminal', args: null, consequence: '', hidden: false, action: 'ls', reason: '', why: '', details: null, choices: [], multiSelect: false, createdAt: 1, expiresAt: null }))
  hermes.emit('state', 'connected'); expect(await until(async () => (await api.get('/api/decisions/history')).decisions[0])).toMatchObject({ id: 'old', state: 'closed' })
})
