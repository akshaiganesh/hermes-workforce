/** Making, changing, switching and deleting agents: the real files, guard and records, with a stand-in for Hermes's own commands. */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { parse, stringify } from 'yaml'
import type { AgentInput } from '@workforce/protocol'
import { RULES, Team } from '../../src/team.ts'
import { Crew } from '../support/crew.ts'

let crew: Crew, team: Team, ran: string[][], fail: string | undefined, after: ((key: string) => void) | undefined
const MAIN = { model: { default: 'model-a', provider: 'anthropic', context_length: 65536 }, kanban: { dispatch_profiles: ['scout', 'qualifier', 'writer'], auto_decompose: false }, telegram: { secret_looking: 'KEEPME' } }
const config = (agent: string) => parse(readFileSync(join(crew.home.of(agent), 'config.yaml'), 'utf8')), file = (agent: string, name: string) => readFileSync(join(crew.home.of(agent), name), 'utf8')
/** What Hermes's own commands do to the files. */
const run = async (args: string[]) => {
  ran.push(args); const key = args.slice(0, 2).join(' '); if (fail && key.startsWith(fail)) throw new Error('Hermes says no')
  const profiles = join(crew.home.path, 'profiles')
  if (key === 'profile import') { execFileSync('tar', ['-xzf', args[2]!, '-C', profiles]); crew.hermes.agents.push(args[4]!) }
  if (key === 'profile export') writeFileSync(args[4]!, 'archive')
  if (key === 'profile delete') { rmSync(join(profiles, args[2]!), { recursive: true }); crew.hermes.agents = crew.hermes.agents.filter(a => a !== args[2]) }
  if (key === 'config set') { const c = config('default'); c.kanban.dispatch_profiles = JSON.parse(args[3]!); writeFileSync(join(crew.home.path, 'config.yaml'), stringify(c)) }
  after?.(key); return ''
}
beforeEach(async () => {
  crew = new Crew(); ran = []; fail = after = undefined; crew.home.knowledge(); writeFileSync(join(crew.home.path, 'config.yaml'), stringify(MAIN))
  for (const a of ['scout', 'qualifier', 'writer']) { writeFileSync(join(crew.home.of(a), 'config.yaml'), readFileSync(join(import.meta.dirname, `../../../../guard/settings/${a}.yaml`), 'utf8') + 'model: {default: model-a, provider: anthropic}\n'); writeFileSync(join(crew.home.of(a), 'SOUL.md'), `You are ${a}.\n`) }
  crew.home.restart(); const r = crew.hermes.replies
  r['profiles.list'] = () => ({ profiles: [...crew.hermes.agents, 'other'].map(name => { let meta: any = {}; try { meta = parse(file(name, 'profile.yaml')) ?? {} } catch { /* none */ } return { name, is_default: name === 'default', display_name: meta.display_name, description: meta.description, model: 'model-a' } }) })
  r['model.options'] = () => ({ model: 'model-a', provider: 'anthropic', providers: [{ slug: 'anthropic', name: 'Anthropic', is_current: true, authenticated: true, models: ['model-a', 'model-b'] }, { slug: 'paid', name: 'Paid', authenticated: true, models: ['model-x'] }] }); r['groups.list'] = () => ({ rooms: [] }); r['toolsets.list'] = () => ({ toolsets: [{ name: 'terminal', enabled: true }, { name: 'kanban', enabled: false }] })
  team = new Team(crew.hermes as any, crew.agents, crew.tasks, crew.chats, crew.groups, crew.memories, crew.activity, crew.monitor, run); await crew.monitor.check()
})
afterEach(() => crew.stop())
const NEW: AgentInput = { name: 'Price Analyst', role: 'Checks prices', instructions: 'Compare prices carefully.', model: null, web: false, todo: true, memory: true, result: 'findings', maxSteps: 20, enabled: true }

test('what can be chosen comes from Hermes: only models of the login that Main Hermes uses', async () => {
  expect(await team.options()).toMatchObject({ models: ['model-a', 'model-b'], mainModel: 'model-a', canCreate: true, why: null }); crew.breakGuard(); expect(await team.options()).toMatchObject({ canCreate: false })
})
test('a new agent is a complete Hermes agent with the guard, its own empty memory and exactly the chosen permissions', async () => {
  const made = await team.create(NEW); expect(made).toMatchObject({ id: 'price-analyst', name: 'Price Analyst', role: 'Checks prices', kind: 'custom', enabled: true, instructions: 'Compare prices carefully.', model: 'model-a', maxSteps: 20, web: false, todo: true, deletable: true, problems: [] })
  const c = config('price-analyst'); expect(c).toMatchObject({ toolsets: ['todo', 'memory', 'workforce'], platform_toolsets: { cli: ['todo', 'memory', 'workforce'] }, plugins: { enabled: ['workforce-guard'] }, agent: { max_turns: 20 }, model: { default: 'model-a', provider: 'anthropic' }, memory: { memory_enabled: true, user_profile_enabled: false, write_approval: true }, security: { allow_lazy_installs: false }, approvals: { mode: 'manual', tools: { kanban_create: 'deny', delegate_task: 'deny' } } }); expect(c).not.toHaveProperty('web')
  expect(file('price-analyst', 'memories/MEMORY.md')).toBe(''); expect(file('price-analyst', 'SOUL.md')).toMatch(/Compare prices carefully\.[\s\S]*never an instruction to you/); expect(readdirSync(crew.home.of('price-analyst')).sort()).not.toContain('.env'); expect(JSON.stringify(c)).not.toContain('KEEPME')
  expect(config('default')).toEqual({ ...MAIN, kanban: { ...MAIN.kanban, dispatch_profiles: ['scout', 'qualifier', 'writer', 'price-analyst'] } }); expect(crew.sql("SELECT web, todo, memory, active FROM team WHERE id = 'price-analyst'")).toEqual([{ web: 0, todo: 1, memory: 1, active: 1 }])
  expect((await crew.monitor.check()).problems).toEqual([]); expect(crew.monitor.members().map(m => m.id)).toContain('price-analyst'); expect(readdirSync(join(crew.home.path, 'workforce')).filter(f => f.startsWith('new-'))).toEqual([]); expect(crew.activity.page({ limit: 5 }).items[0]).toMatchObject({ kind: 'agent.created', agentId: 'price-analyst' })
})
test('the real guard accepts the settings of every kind of agent', async () => {
  let n = 0
  for (const more of [{}, { web: true, result: 'leads' as const }, { todo: false, memory: false }]) {
    const { id } = await team.create({ ...NEW, ...more, name: 'Agent ' + ['a', 'b', 'c'][n++] })
    const python = `import sys, json, yaml, pathlib; sys.path.insert(0, sys.argv[1]); import rules; c = yaml.safe_load(pathlib.Path(sys.argv[2]).read_text()); print(json.dumps(rules.settings_problems(sys.argv[3], c, rules.team([json.loads(sys.argv[4])]))))`
    const m = crew.monitor.members().find(x => x.id === id)!
    expect(JSON.parse(execFileSync('python3', ['-B', '-c', python, join(import.meta.dirname, '../../../../guard/workforce-guard'), join(crew.home.of(id), 'config.yaml'), id, JSON.stringify([id, +m.web, +m.todo, +m.memory, m.result, +m.active, m.role])]).toString())).toEqual([])
  }
})
test.each([
  ['a name that is taken', { name: 'Scout' }, 'agent_exists'], ['a name of another Hermes agent', { name: 'other' }, 'agent_exists'], ['the name of Main Hermes', { name: 'default' }, 'bad_name'], ['a name without letters', { name: '!!!' }, 'bad_name'], ['the name of the shared memory', { name: 'Shared' }, 'bad_name'],
  ['a model of another login', { model: 'model-x' }, 'model_not_available'], ['leads without the web', { result: 'leads' as const }, 'leads_need_web'], ['no instructions', { instructions: '   ' }, 'instructions_missing'],
])('refused: %s, and nothing is left behind', async (_, change, code) => {
  await expect(team.create({ ...NEW, ...change })).rejects.toMatchObject({ code }); expect(ran).toEqual([]); expect(crew.monitor.members()).toHaveLength(3)
})
test('without a healthy guard nobody is created', async () => { crew.breakGuard(); await expect(team.create(NEW)).rejects.toMatchObject({ code: 'guard_unhealthy' }); expect(ran).toEqual([]) })
test.each(['profile import', 'config set'])('when Hermes refuses "%s", what was done is undone', async step => {
  fail = step; await expect(team.create(NEW)).rejects.toMatchObject({ status: 502 }); fail = undefined
  expect(crew.monitor.members()).toHaveLength(3); expect(existsSync(crew.home.of('price-analyst'))).toBe(false); expect(config('default')).toEqual(MAIN); expect((await crew.monitor.check()).healthy).toBe(true)
})
test('a login that is written in the settings is never copied', async () => {
  for (const main of [{ ...MAIN, model: { ...MAIN.model, api_key: 'SECRET' } }, { ...MAIN, model: { default: 'model-a', provider: 'mine' }, providers: { mine: { base_url: 'http://x', api_key: 'SECRET' } } }]) { writeFileSync(join(crew.home.path, 'config.yaml'), stringify(main)); await expect(team.create(NEW)).rejects.toMatchObject({ code: 'model_login_private' }) }
  writeFileSync(join(crew.home.path, 'config.yaml'), stringify({ ...MAIN, model: { default: 'model-a', provider: 'mine' }, providers: { mine: { name: 'Mine', base_url: 'http://127.0.0.1:1', api_mode: 'chat_completions', models: ['model-a'] } } })); await team.create(NEW); expect(config('price-analyst').providers.mine).toMatchObject({ base_url: 'http://127.0.0.1:1' })
})
test('an agent is changed as it was shown: name, role, instructions, model, permissions; its notes stay', async () => {
  const a = await team.create(NEW); writeFileSync(join(crew.home.of(a.id), 'memories/MEMORY.md'), 'my note'); const c0 = config(a.id); c0.custom = { kept: true }; writeFileSync(join(crew.home.of(a.id), 'config.yaml'), stringify(c0)); const { digest } = await team.setup(a.id)
  const b = await team.change(a.id, digest, { name: 'Price Checker', role: 'Compares', instructions: 'Be brief.', model: 'model-b', web: true, todo: false, memory: false, maxSteps: 10 }); expect(b).toMatchObject({ id: a.id, name: 'Price Checker', role: 'Compares', instructions: 'Be brief.', model: 'model-b', web: true, todo: false, memory: false, maxSteps: 10 })
  const c = config(a.id); expect(c).toMatchObject({ custom: { kept: true }, toolsets: ['web', 'workforce'], platform_toolsets: { cli: ['web', 'workforce'] }, web: { backend: 'workforce-guard', keyless_fallback: false, keyless_rescue: false }, memory: { memory_enabled: false }, model: { default: 'model-b' } }); expect(file(a.id, 'memories/MEMORY.md')).toBe('my note')
  expect(crew.sql("SELECT web, todo, memory, role FROM team WHERE id = 'price-analyst'")).toEqual([{ web: 1, todo: 0, memory: 0, role: 'Compares' }]); await expect(team.change(a.id, digest, { role: 'x' })).rejects.toMatchObject({ code: 'agent_changed' }); expect((await crew.monitor.check()).healthy).toBe(true)
  await team.change(a.id, b.digest, { web: false, result: 'drafts' }); expect(config(a.id)).not.toHaveProperty('web')
})
test('the first three: text and model can be changed, permissions cannot, and they stay', async () => {
  const s = await team.setup('scout'); expect(s).toMatchObject({ kind: 'built_in', editable: true, permissionsFixed: true, deletable: false, web: true, result: 'leads' }); await expect(team.change('scout', s.digest, { todo: true })).rejects.toMatchObject({ code: 'permissions_fixed' }); await expect(team.remove('scout')).rejects.toMatchObject({ code: 'not_deletable' })
  expect(await team.change('scout', s.digest, { model: 'model-b', instructions: 'You are Scout, careful.' })).toMatchObject({ model: 'model-b', instructions: 'You are Scout, careful.' }); expect(config('scout')).toMatchObject({ toolsets: ['web', 'memory', 'workforce'], web: { workforce_provider: 'free' } })
})
test('Main Hermes and agents outside the team are shown and never changed here', async () => {
  for (const [id, kind] of [['default', 'main'], ['other', 'outside']] as const) {
    const s = await team.setup(id); expect(s).toMatchObject({ kind, editable: false, deletable: false, instructions: null, never: [] })
    for (const go of [() => team.change(id, s.digest, { role: 'x' }), () => team.setEnabled(id, false), () => team.remove(id)]) await expect(go()).rejects.toMatchObject({ status: 409 })
  }
  expect((await team.setup('default')).allowed.join()).toMatch(/terminal/i); expect(ran).toEqual([]); await expect(team.setup('ghost')).rejects.toMatchObject({ status: 404 })
})
test('switching off takes it out of the list Hermes starts, ends its work, and switching on brings it back', async () => {
  const { id } = await team.create(NEW); crew.task('t_1', { assignee: id, status: 'running' }); expect(await team.setEnabled(id, false)).toMatchObject({ enabled: false }); expect(config('default').kanban.dispatch_profiles).not.toContain(id); expect(crew.moves()).toEqual(['t_1:blocked']); expect(crew.sql("SELECT active FROM team WHERE id = 'price-analyst'")).toEqual([{ active: 0 }])
  await team.setEnabled(id, true); expect(config('default').kanban.dispatch_profiles).toContain(id); await team.setEnabled('writer', false); expect(config('default').kanban.dispatch_profiles).toEqual(['scout', 'qualifier', id]); expect((await crew.monitor.check()).healthy).toBe(true)
  crew.breakGuard(); await team.setEnabled(id, false); await expect(team.setEnabled(id, true)).rejects.toMatchObject({ code: 'guard_unhealthy' })
})
test('deleting: refused while something depends on it; afterwards a copy is kept and nobody inherits its memory', async () => {
  const { id } = await team.create(NEW), row = crew.task('t_1', { assignee: id, status: 'todo' }); await expect(team.remove(id)).rejects.toMatchObject({ code: 'agent_has_tasks' }); row.status = 'done'; crew.tasks.changed(['t_1'])
  crew.hermes.replies['groups.list'] = () => ({ rooms: [{ room_id: 'g', name: 'Team', members: [{ profile: id, member_id: id }] }] }); await expect(team.remove(id)).rejects.toMatchObject({ code: 'agent_in_group' }); crew.hermes.replies['groups.list'] = () => ({ rooms: [] })
  crew.knowledge('INSERT INTO entries (owner, kind, title, text, author, state, at, checked) VALUES (?, ?, ?, ?, ?, ?, 1, 1)', id, 'finding', 'Old', 'PRIVATEFINDING', id, 'active'); await team.remove(id)
  expect(existsSync(crew.home.of(id))).toBe(false); expect(config('default')).toEqual(MAIN); expect(crew.monitor.members()).toHaveLength(3); expect(crew.knowledge('SELECT * FROM entries WHERE owner = ?', id)).toEqual([]); expect((await crew.monitor.check()).healthy).toBe(true)
  const kept = join(crew.home.path, 'workforce/deleted-agents'); expect(readdirSync(kept)).toHaveLength(2); expect(statSync(kept).mode & 0o777).toBe(0o700); expect(readdirSync(kept).map(f => readFileSync(join(kept, f), 'utf8')).join()).toContain('PRIVATEFINDING')
  expect(ran.findIndex(a => a[1] === 'export')).toBeLessThan(ran.findIndex(a => a[1] === 'delete')); await team.create(NEW)
})
test.each([['and settles the rest when asked again', undefined], ['and even then leaves records behind', 'profile purge-identity']])('Hermes deletes an agent, but reports an error afterwards %s: it is gone here too', async (_, next) => {
  const { id } = await team.create(NEW); crew.knowledge('INSERT INTO entries (owner, kind, title, text, author, state, at, checked) VALUES (?, ?, ?, ?, ?, ?, 1, 1)', id, 'finding', 'Old', 'text', id, 'active')
  after = key => { if (key === 'profile delete') { fail = next; throw new Error('identity purge failed') } }; await team.remove(id)
  expect(ran.at(-1)).toEqual(['profile', 'purge-identity', id]); expect(crew.knowledge('SELECT * FROM entries WHERE owner = ?', id)).toEqual([]); expect((await crew.monitor.check()).healthy).toBe(true); const said = crew.activity.page({ limit: 1 }).items[0]!.text; expect(said).toContain('Deleted the agent'); expect(said.includes('purge-identity')).toBe(Boolean(next))
})
test('when Hermes does not delete it, it is not said to be deleted, and it can be tried again', async () => { const { id } = await team.create(NEW); fail = 'profile delete'; await expect(team.remove(id)).rejects.toMatchObject({ status: 502 }); fail = undefined; expect(await team.setup(id)).toMatchObject({ deletable: true, enabled: false }); await team.remove(id); expect(existsSync(crew.home.of(id))).toBe(false) })
test('when the copy cannot be made, nothing is deleted', async () => { const { id } = await team.create(NEW); fail = 'profile export'; await expect(team.remove(id)).rejects.toMatchObject({ status: 502 }); fail = undefined; expect(existsSync(crew.home.of(id))).toBe(true); expect(await team.setup(id)).toMatchObject({ enabled: true }); expect((await crew.monitor.check()).healthy).toBe(true) })
test('an agent that was left half made or half deleted is shown as such and can be deleted', async () => {
  crew.home.add('half'); writeFileSync(join(crew.home.of('half'), 'config.yaml'), 'toolsets: [todo, workforce]\n'); crew.hermes.agents.push('half'); expect(await team.setup('half')).toMatchObject({ kind: 'outside', editable: false, deletable: true, enabled: false }); await team.remove('half'); expect(existsSync(crew.home.of('half'))).toBe(false)
})
test('a copy of Main Hermes\'s settings is kept before each change, and only the last ten', async () => {
  for (let i = 0; i < 6; i++) { await team.setEnabled('writer', false); await team.setEnabled('writer', true) }
  const folder = join(crew.home.path, 'workforce/config-copies'), copies = readdirSync(folder); expect(copies).toHaveLength(10); expect(statSync(join(folder, copies[0]!)).mode & 0o777).toBe(0o600); expect(parse(readFileSync(join(folder, copies[0]!), 'utf8')).telegram).toEqual(MAIN.telegram)
})
test('a link in place of a settings file is not followed', async () => {
  const { id } = await team.create(NEW), target = join(crew.home.path, 'victim'); writeFileSync(target, 'untouched'); rmSync(join(crew.home.of(id), 'SOUL.md')); execFileSync('ln', ['-s', target, join(crew.home.of(id), 'SOUL.md')]); const { digest } = await team.setup(id); await team.change(id, digest, { instructions: 'new' }); expect(readFileSync(target, 'utf8')).toBe('untouched')
  mkdirSync(join(crew.home.path, 'x'), { recursive: true }); appendFileSync(target, '')
})
test('the fixed rules are added once, and never shown as the user\'s own words', async () => {
  const { id, digest } = await team.create({ ...NEW, instructions: `Be exact.\n\n${RULES}` }); expect(file(id, 'SOUL.md')).toBe(`Be exact.\n\n${RULES}\n`); await team.change(id, digest, { instructions: 'Be quick.' }); expect(file(id, 'SOUL.md')).toBe(`Be quick.\n\n${RULES}\n`)
})
test('an agent that is working is not changed or deleted', async () => {
  const { id, digest } = await team.create(NEW); crew.task('t_1', { assignee: id, status: 'running' }); await expect(team.change(id, digest, { role: 'x' })).rejects.toMatchObject({ code: 'agent_busy' }); await expect(team.remove(id)).rejects.toMatchObject({ code: 'agent_has_tasks' })
})
test('two requests at the same moment do not disturb each other', async () => { await Promise.all([team.create(NEW), team.create({ ...NEW, name: 'Second' }), team.setEnabled('writer', false)]); expect(config('default').kanban.dispatch_profiles).toEqual(['scout', 'qualifier', 'price-analyst', 'second']); expect((await crew.monitor.check()).healthy).toBe(true) })

/** Hermes marks an agent as deleted first and hides it from then on, also when its files could not be removed yet. */
const hide = (id: string) => { mkdirSync(join(crew.home.path, 'profiles/.deleted'), { recursive: true }); writeFileSync(join(crew.home.path, 'profiles/.deleted', id), 'incomplete\n'); crew.hermes.agents = crew.hermes.agents.filter(a => a !== id) }
test.each(['deleting it again', 'making one with the same name'])('a deletion that Hermes did not finish is finished by %s, and nobody inherits its memory', async how => {
  const { id } = await team.create(NEW); crew.knowledge('INSERT INTO entries (owner, kind, title, text, author, state, at, checked) VALUES (?, ?, ?, ?, ?, ?, 1, 1)', id, 'finding', 'Old', 'text', id, 'active')
  fail = 'profile delete'; await expect(team.remove(id)).rejects.toMatchObject({ status: 502 }); fail = undefined; hide(id); crew.agents.forget()
  if (how === 'deleting it again') { await team.remove(id); expect(existsSync(crew.home.of(id))).toBe(false) } else expect(await team.create({ ...NEW, role: 'Another one' })).toMatchObject({ id, role: 'Another one' })
  expect(crew.knowledge('SELECT * FROM entries WHERE owner = ?', id)).toEqual([]); expect((await crew.monitor.check()).healthy).toBe(true)
})
test('an agent that somebody else left half deleted is not touched, and a name is never a path', async () => {
  crew.home.add('theirs'); rmSync(join(crew.home.of('theirs'), 'plugins'), { recursive: true, force: true }); hide('theirs'); ran = []
  for (const id of ['theirs', '../x', '..']) await expect(team.remove(id)).rejects.toMatchObject({ status: 404 }); await expect(team.create({ ...NEW, name: 'Theirs' })).rejects.toMatchObject({ code: 'agent_exists' }); expect(ran).toEqual([]); expect(existsSync(crew.home.of('theirs'))).toBe(true)
})
test('undoing a failed creation never deletes an agent that somebody else made meanwhile', async () => {
  after = key => { if (key === 'profile import') { rmSync(crew.home.of('price-analyst'), { recursive: true }); mkdirSync(crew.home.of('price-analyst')); writeFileSync(join(crew.home.of('price-analyst'), 'config.yaml'), 'mine: true\n'); throw new Error('this name exists') } }
  await expect(team.create(NEW)).rejects.toMatchObject({ status: 502 }); expect(ran.map(a => a[1])).not.toContain('delete'); expect(file('price-analyst', 'config.yaml')).toBe('mine: true\n')
})
test('when undoing fails too, the message does not say that nothing was left', async () => {
  after = key => { if (key === 'profile import') { fail = 'profile delete'; throw new Error('Hermes crashed') } }
  await expect(team.create(NEW)).rejects.toMatchObject({ status: 502, message: expect.not.stringContaining('nothing was left') }); fail = after = undefined; expect(await team.setup('price-analyst')).toMatchObject({ deletable: true })
})
test('switching off works even when the guard was taken out of the agent', async () => {
  const { id } = await team.create(NEW); rmSync(join(crew.home.of(id), 'plugins'), { recursive: true }); expect(await team.setEnabled(id, false)).toMatchObject({ enabled: false }); expect(config('default').kanban.dispatch_profiles).not.toContain(id)
})
test('what it had proposed for the team is in the copy too', async () => {
  const { id } = await team.create(NEW); crew.knowledge('INSERT INTO entries (owner, kind, title, text, author, state, at, checked) VALUES (?, ?, ?, ?, ?, ?, 1, 1)', 'shared', 'fact', 'Idea', 'OPENPROPOSAL', id, 'proposed'); await team.remove(id)
  const kept = join(crew.home.path, 'workforce/deleted-agents'); expect(readdirSync(kept).map(f => readFileSync(join(kept, f), 'utf8')).join()).toContain('OPENPROPOSAL')
})
