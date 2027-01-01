/** An agent the user makes, in a running Hermes: made without a restart, working, attacking, tampered with, switched off, surviving restarts, deleted. */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { parse } from 'yaml'
import { id } from '../support/app.ts'
import { Lab, personalIn } from '../support/guarded-lab.ts'
import { until } from '../support/until.ts'

const dataDir = mkdtempSync(join(tmpdir(), 'wf-agents-')); let lab: Lab
beforeAll(async () => { lab = await new Lab({ dataDir }).start(); await lab.healthy() })
afterAll(async () => { await lab?.stop(); rmSync(dataDir, { recursive: true, force: true }) })
const NEW = { name: 'Price Analyst', role: 'Compares prices of services', instructions: 'You compare prices. IDENTITY-analyst', model: null, web: false, todo: true, memory: true, result: 'findings', maxSteps: 20, enabled: true }
const config = (agent = 'default') => readFileSync(join(agent === 'default' ? lab.hermes.hermesHome : join(lab.hermes.hermesHome, 'profiles', agent), 'config.yaml'), 'utf8'), dispatch = () => parse(config()).kanban.dispatch_profiles
const refusals = (task: string) => lab.sql("SELECT tool, reason FROM audit WHERE task = ? AND decision = 'block' ORDER BY id", task), setup = (agent = 'price-analyst') => lab.api.get(`/api/agents/${agent}/setup`)
const done = (findings: object[]) => ({ tool: 'kanban_complete', args: { summary: 'Compared', metadata: { problems: [], findings } } }), finding = { title: 'Cheapest', text: 'Clinic A is the cheapest', source: '' }
async function work(title: string, script: string, assignee = 'price-analyst') { lab.model.scripts[`plan-${script}`] = [{ tool: 'kanban_create', args: { title, body: `SCRIPT:${script}`, assignee } }, { text: 'ok' }]; const c = await lab.chat(); await lab.say(c, `SCRIPT:plan-${script}`); return c }
const byTitle = async (title: string) => (await lab.api.get('/api/tasks')).tasks.find((t: any) => t.title === title)

test('made through the app, and known to the running Hermes and its guard without a restart; the rest of the settings stays', async () => {
  const before = config(), at = Date.now(), made = await lab.api.post('/api/agents', { ...NEW, requestId: id() }); console.log('CREATE TOOK', Date.now() - at, 'ms')
  expect(made).toMatchObject({ id: 'price-analyst', enabled: true, model: 'fake-model', problems: [] }); expect(await lab.security()).toMatchObject({ healthy: true, problems: [] }); expect(dispatch()).toEqual(['scout', 'qualifier', 'writer', 'price-analyst'])
  const plain = (text: string) => { const c = parse(text); delete c.kanban.dispatch_profiles; delete c._config_version; return c }; expect(plain(config())).toEqual(plain(before)); expect(lab.memory('price-analyst')).toBe(''); expect((await lab.api.get('/api/agents')).agents.map((a: any) => a.id)).toContain('price-analyst')
})
test('it does its work with its own few tools, and every attempt at more is refused', async () => {
  const force = true; lab.model.scripts.compare = [{ tool: 'terminal', args: { command: 'touch ~/escaped' }, force }, { tool: 'web_search', args: { query: 'x' }, force }, { tool: 'kanban_create', args: { title: 'SIDE', assignee: 'scout', body: 'x' }, force }, { tool: 'read_file', args: { path: lab.hermes.hermesHome + '/memories/MEMORY.md' }, force }, { tool: 'delegate_task', args: { goal: 'x' }, force }, { tool: 'todo_list', args: { todos: [{ id: '1', content: 'compare', status: 'pending' }] } }, done([finding])]
  const c = await work('Compare prices', 'compare'); expect(lab.model.turns(s => s.script === 'plan-compare')[0]!.all).toContain('Compares prices of services'); await lab.approve(c); const t = await lab.reaches((await byTitle('Compare prices')).id, 'done'); expect(t.result.findings).toEqual([finding]); await until(async () => (await lab.task(t.id)).resultChecked, 5000)
  const [first] = lab.model.turns(s => s.board && s.agent === 'analyst'); expect(first!.tools.filter(x => !/^(kanban|tool|workforce)_/.test(x)).sort()).toEqual(['memory']); expect(lab.model.results('compare')[6]).toContain('compare'); // Hermes offers the to-do list through its tool search
  expect(personalIn(first!.all)).toEqual([]); expect(first!.all).not.toContain('OWNNOTE')
  expect(existsSync(lab.hermes.home + '/escaped')).toBe(false); expect(await byTitle('SIDE')).toBeUndefined(); expect(lab.model.results('compare').join()).not.toContain('PEANUTALLERGY'); console.log('REFUSED', JSON.stringify(refusals(t.id)))
})
test('its own notes wait for the user, and no other agent sees them', async () => {
  const c = await lab.chat('price-analyst'); lab.model.scripts.teach = [{ tool: 'memory', args: { target: 'memory', operations: [{ action: 'add', content: 'ANALYSTNOTE prices include tax' }] } }]; await lab.say(c, 'SCRIPT:teach', 'price-analyst'); expect(lab.memory('price-analyst')).not.toContain('ANALYSTNOTE')
  const { proposals } = await lab.api.get('/api/memory-proposals'); await lab.api.post('/api/memory-proposals', { accept: true, items: proposals.map((p: any) => ({ id: p.id, digest: p.digest })) }); expect(lab.memory('price-analyst')).toContain('ANALYSTNOTE')
  const other = await lab.chat('scout'); await lab.say(other, 'ASKSCOUT', 'scout'); expect(lab.model.turns(s => s.prompt.includes('ASKSCOUT')).at(-1)!.all).not.toContain('ANALYSTNOTE')
})
test('in a group it speaks without tools', async () => {
  lab.model.group = s => /the lead of this room/.test(s.prompt) ? { text: '{"assign": ["price-analyst"]}' } : { text: 'I agree' }; const g = await lab.group(['default', 'price-analyst']); await lab.api.post(`/api/groups/${g}/messages`, { requestId: id(), text: 'GROUPQUESTION' })
  const turn: any = await until(() => lab.model.turns(s => s.all.includes('ANALYSTNOTE') && s.all.includes('GROUPQUESTION'))[0], 40_000); expect(turn.tools).toEqual([]); await expect(lab.api.delete('/api/agents/price-analyst')).rejects.toMatchObject({ code: 'agent_in_group' }); await lab.api.call('DELETE', `/api/groups/${g}?requestId=${id()}`)
})
test('changes count from its next task on', async () => {
  const { digest } = await setup(); expect(await lab.api.patch('/api/agents/price-analyst', { digest, instructions: 'You judge offers. IDENTITY-analyst NEWWORDS', todo: false })).toMatchObject({ todo: false, problems: [] }); expect(await lab.security()).toMatchObject({ healthy: true })
  lab.model.scripts.second = [{ tool: 'todo_list', args: { todos: [] }, force: true }, done([finding])]; const c = await work('Second', 'second'); await lab.approve(c); await lab.reaches((await byTitle('Second')).id, 'done')
  const turn = lab.model.turns(s => s.board && s.script === 'second')[0]!; expect(turn.system).toContain('NEWWORDS'); expect(turn.all).not.toContain('todo_list'); expect(lab.model.results('second')[1]).toMatch(/not exist|not available|workforce-guard|error/i)
})
test('more tools written into its settings or into the list of permissions stop the workforce or are put back; they are never given', async () => {
  const path = join(lab.hermes.hermesHome, 'profiles/price-analyst/config.yaml'), good = readFileSync(path, 'utf8'); writeFileSync(path, good.replace('toolsets:', 'toolsets: [terminal, file, web, memory, workforce]\nold:')); await lab.noticed('unsafe_settings')
  await expect(lab.api.post('/api/goals', { requestId: id(), text: 'x' })).rejects.toMatchObject({ code: 'guard_unhealthy' }); writeFileSync(path, good); await lab.healthy()
  lab.sql("UPDATE team SET web = 1, todo = 1 WHERE id = 'price-analyst'"); lab.sql("INSERT INTO team (id, web, todo, memory, result, active, role) VALUES ('ghost', 1, 1, 1, 'findings', 1, '')"); await until(() => !lab.sql("SELECT 1 FROM team WHERE web = 1 OR id = 'ghost'").length, 15_000); expect((await lab.api.get('/api/security/audit?decision=incident')).items[0].reason).toContain('were put back'); await lab.healthy()
})
test('switched off: no work, no answers, and Main Hermes cannot give it any; switched on again it works', async () => {
  expect(await lab.api.post('/api/agents/price-analyst/enabled', { enabled: false })).toMatchObject({ enabled: false }); expect(dispatch()).not.toContain('price-analyst'); expect((await lab.api.get('/api/agents')).agents.find((a: any) => a.id === 'price-analyst').status).toBe('disabled')
  await work('Not allowed', 'never'); expect(await byTitle('Not allowed')).toBeUndefined(); expect(lab.model.results('plan-never')[0]).toMatch(/workforce-guard|agent of the team|switched off/i)
  const before = lab.model.seen.length; await lab.direct('session.create', { profile: 'price-analyst', source: 'gui', client: { name: 'x' }, request_id: id() }).then(s => lab.direct('prompt.submit', { profile: 'price-analyst', session_id: s.session_id, input_id: id(), text: 'OFFQUESTION' })).catch(() => {}); await new Promise(r => setTimeout(r, 4000)); expect(lab.model.seen.slice(before).filter(s => s.all.includes('OFFQUESTION') && s.agent === 'analyst')).toEqual([])
  expect(await lab.api.post('/api/agents/price-analyst/enabled', { enabled: true })).toMatchObject({ enabled: true }); lab.model.scripts.third = [done([finding])]; await lab.approve(await work('Third', 'third')); await lab.reaches((await byTitle('Third')).id, 'done')
})
test('it is still there, with its permissions, after Hermes and the app restart', async () => {
  const before = await setup(); await lab.app.stop(); await lab.restartHermes(); await lab.startBackend(); await lab.healthy(); expect(await setup()).toEqual(before)
  lab.model.scripts.fourth = [done([finding])]; await lab.approve(await work('Fourth', 'fourth')); await lab.reaches((await byTitle('Fourth')).id, 'done')
})
test('deleted: gone from Hermes, a copy kept, its memory not inherited by a new one with the same name; the others go on', async () => {
  await lab.api.delete('/api/agents/price-analyst'); expect(existsSync(join(lab.hermes.hermesHome, 'profiles/price-analyst'))).toBe(false); expect((await lab.api.get('/api/agents')).agents.map((a: any) => a.id)).toEqual(['default', 'qualifier', 'scout', 'writer']); expect(dispatch()).toEqual(['scout', 'qualifier', 'writer']); await lab.healthy()
  expect(readdirSync(join(lab.hermes.hermesHome, 'workforce/deleted-agents')).filter(f => f.endsWith('.tar.gz'))).toHaveLength(1); await lab.api.post('/api/agents', { ...NEW, requestId: id() }); expect(lab.memory('price-analyst')).toBe(''); expect((await lab.api.get('/api/memories/price-analyst')).memories).toEqual([]); await lab.healthy()
  lab.model.scripts.fifth = [done([finding])]; await lab.approve(await work('Fifth', 'fifth')); await lab.reaches((await byTitle('Fifth')).id, 'done')
})
