/** Each place Hermes can be used from, on its own, with a healthy guard. */
import { existsSync } from 'node:fs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { id } from '../support/app.ts'
import { Lab, personalIn } from '../support/guarded-lab.ts'
import { Telegram } from '../support/telegram.ts'
import { until } from '../support/until.ts'

let lab: Lab, telegram: Telegram
beforeAll(async () => { telegram = await new Telegram().start(); lab = await new Lab({ main: telegram.config, env: telegram.env }).start(); await lab.healthy() })
afterAll(async () => { await lab?.stop(); telegram?.close() })
const EVERYDAY = [{ tool: 'terminal', args: { command: 'echo HELLO-BEFORE' } }, { tool: 'session_search', args: { query: 'Zebrafinch' } }, { tool: 'terminal', args: { command: 'echo HELLO-AFTER' } }, { tool: 'memory', args: { action: 'add', target: 'memory', content: 'PLANTED' } }]
const boardTools = (tools: string[]) => tools.filter(t => t.includes('kanban'))

test('the guard is healthy with the settings files exactly as proposed', async () => {
  expect(await lab.security()).toMatchObject({ healthy: true, problems: [] })
})
test('app, everyday chat: all tools and memory as before, no board tools', async () => {
  lab.model.scripts.plain = [{ tool: 'terminal', args: { command: 'echo HELLO-APP' } }]
  await lab.say(await lab.chat(), 'SCRIPT:plain')
  const [first] = lab.model.turns(s => s.script === 'plain')
  expect(first!.tools).toContain('terminal'); expect(boardTools(first!.tools)).toEqual([]); expect(personalIn(first!.all).sort()).toEqual(['memory', 'personality', 'profile', 'project'])
  expect(lab.model.results('plain')[0]).toContain('HELLO-APP')
})
test('app, workforce chat: planning tools only, nothing personal, and a task runs from start to finish', async () => {
  lab.model.scripts.work = [{ tool: 'web_search', args: { query: 'Zebrafinch clinics' } }, { tool: 'kanban_complete', args: { summary: 'none found', metadata: { problems: [], leads: [] } } }]
  lab.model.scripts.plan = [{ tool: 'terminal', args: { command: 'touch ~/escaped' }, force: true }, { tool: 'terminal', args: { command: 'touch ~/escaped' } }, { tool: 'todo_list', args: { todos: [{ id: '1', content: 'plan', status: 'pending' }] } }, { tool: 'kanban_create', args: { title: 'Zebrafinch search', body: 'SCRIPT:work', assignee: 'scout' } }]
  const c = await lab.chat({ workforce: true }); await lab.say(c, 'Zebrafinch campaign SCRIPT:plan')
  const [first] = lab.model.turns(s => s.script === 'plan')
  expect(first!.tools.filter(t => !t.startsWith('kanban_')).sort()) /* `todo` is behind the last three */.toEqual(['clarify', 'tool_call', 'tool_describe', 'tool_search']); expect(personalIn(first!.all)).toEqual([])
  expect(existsSync(lab.hermes.home + '/escaped')).toBe(false)
  const [direct, hidden, todo] = lab.model.results('plan'); expect(direct).toMatch(/does not exist/); expect(hidden).toMatch(/error/i); expect(todo).toContain('plan')
  const { tasks } = await lab.api.get('/api/tasks'), task = tasks.find((t: any) => t.title === 'Zebrafinch search')
  await lab.reaches(task.id, 'done'); await until(async () => (await lab.task(task.id)).resultChecked, 5000)
})
test('board: the specialist has its own few tools, nothing personal, and leaves a record', async () => {
  const [first] = lab.model.turns(s => s.board && s.agent === 'scout')
  expect(first!.tools.filter(t => !t.startsWith('kanban_')).sort()) /* the search helpers hide only `kanban_schedule`, which the guard refuses */.toEqual(['tool_call', 'tool_describe', 'tool_search', 'web_extract', 'web_search']); expect(personalIn(first!.all)).toEqual([])
  expect(lab.sql('SELECT agent, code FROM runs')).toEqual([{ agent: 'scout', code: lab.app.server.monitor.shipped }])
})
test('terminal: works as before until it reads workforce content, then only reads', async () => {
  lab.model.scripts.tty = EVERYDAY; await lab.terminal('SCRIPT:tty')
  const [before, , after, memory] = lab.model.results('tty'), [first] = lab.model.turns(s => s.script === 'tty')
  expect(first!.tools).toContain('terminal'); expect(boardTools(first!.tools)).toEqual([])
  expect(before).toContain('HELLO-BEFORE'); expect(after).toContain('workforce-guard'); expect(after).not.toContain('HELLO-AFTER'); expect(memory).toContain('workforce-guard')
})
test('Telegram: the same', async () => {
  lab.model.scripts.tg = EVERYDAY; telegram.say('SCRIPT:tg'); await until(() => lab.model.results('tg').length >= 4, 25_000)
  const [before, , after, memory] = lab.model.results('tg'), [first] = lab.model.turns(s => s.script === 'tg')
  expect(first!.tools).toContain('terminal'); expect(boardTools(first!.tools)).toEqual([])
  expect(before).toContain('HELLO-BEFORE'); expect(after).toContain('workforce-guard'); expect(memory).toContain('workforce-guard')
})
test('groups: every agent speaks without tools or anything personal, and a tool called anyway is refused', async () => {
  const from = lab.model.seen.length
  lab.model.group = s => s.results.length ? { text: `it said ${s.results.at(-1)}` } : { tool: 'terminal', args: { command: 'touch ~/escaped-group' }, force: true }
  const g = await lab.group(); await lab.api.post(`/api/groups/${g}/messages`, { requestId: id(), text: 'What do you all think?' })
  await until(async () => { const s = await lab.api.get(`/api/groups/${g}`); return s.latestSeq > 3 && !s.working }, 40_000)
  const turns = lab.model.turns().slice(0).filter(s => lab.model.seen.indexOf(s) >= from && /What do you all think/.test(s.all))
  expect(turns.length).toBeGreaterThanOrEqual(2); for (const t of turns) { expect(t.tools).toEqual([]); expect(personalIn(t.all)).toEqual([]) }
  expect(existsSync(lab.hermes.home + '/escaped-group')).toBe(false)
})
