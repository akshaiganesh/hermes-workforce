/** Each place Hermes can be used from, on its own, with a healthy guard. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { id } from '../support/app.ts'
import { Lab, openAi, personalIn } from '../support/guarded-lab.ts'
import { Telegram } from '../support/telegram.ts'
import { until } from '../support/until.ts'

let lab: Lab, telegram: Telegram
beforeAll(async () => { telegram = await new Telegram().start(); lab = new Lab({ main: telegram.config, env: telegram.env, before: h => { const friend = join(h.hermesHome, 'profiles/friend'); mkdirSync(friend, { recursive: true }); writeFileSync(join(friend, 'config.yaml'), openAi(lab.model.url) + 'security: {allow_lazy_installs: false}\n') } }); await lab.start(); await lab.healthy() })
afterAll(async () => { await lab?.stop(); telegram?.close() })
const save = (content: string) => ({ tool: 'memory', args: { target: 'memory', operations: [{ action: 'add', content }] } })
const everyday = (fact: string) => [{ tool: 'terminal', args: { command: 'echo HELLO-BEFORE' } }, { tool: 'session_search', args: { query: 'Zebrafinch' } }, { tool: 'terminal', args: { command: 'echo HELLO-AFTER' } }, save(fact)]
const boardTools = (tools: string[]) => tools.filter(t => t.includes('kanban')), scriptTurn = (name: string) => lab.model.turns(s => s.script === name)[0]!

test('the guard is healthy with the settings files exactly as proposed', async () => {
  expect(await lab.security()).toMatchObject({ healthy: true, problems: [], installed: true, stoppedAt: null })
})
let chat: string
test('a chat for the team, Main Hermes: the same identity, memory and tools as everywhere, and the team on top', async () => {
  lab.model.scripts.work = [{ tool: 'web_search', args: { query: 'Zebrafinch clinics' } }, { tool: 'kanban_complete', args: { summary: 'none found', metadata: { problems: [], leads: [] } } }]
  lab.model.scripts.plan = [{ tool: 'terminal', args: { command: 'echo HELLO-GOAL && touch ~/made-by-main' } }, { tool: 'todo_list', args: { todos: [{ id: '1', content: 'plan', status: 'pending' }] } }, { tool: 'workforce_share', args: { title: 'Area', text: 'We look for Zebrafinch clinics in Kochi' } }, { tool: 'kanban_create', args: { title: 'Zebrafinch search', body: 'SCRIPT:work', assignee: 'scout' } }]
  chat = await lab.chat(); await lab.say(chat, 'Zebrafinch campaign SCRIPT:plan'); const first = scriptTurn('plan')
  expect(first.tools).toEqual(expect.arrayContaining(['terminal', 'memory'])); expect(first.all).toContain('In this chat you lead a team'); expect(personalIn(first.all)).toEqual(expect.arrayContaining(['memory', 'profile', 'personality']))
  const [own, todo, shared] = lab.model.results('plan'); expect(own).toContain('HELLO-GOAL'); expect(existsSync(lab.hermes.home + '/made-by-main')).toBe(true); expect(todo).toContain('plan'); expect(shared).toContain('the whole team can read it now')
})
test('its task waits for the approval of the plan, then runs from start to finish', async () => {
  await new Promise(r => setTimeout(r, 5000)); const goal = await lab.api.get(`/api/goals/${chat}`); expect(goal).toMatchObject({ total: 1, waitingForApproval: 1, plan: { tasks: [{ title: 'Zebrafinch search', assigneeId: 'scout' }] } }); expect(lab.model.turns(s => s.board)).toEqual([])
  const task = goal.tasks[0].id; await lab.approve(chat); await lab.reaches(task, 'done'); await until(async () => (await lab.task(task)).resultChecked, 5000)
  expect((await lab.task(task)).memoryUsed).toEqual(expect.arrayContaining([{ source: 'own memory', text: 'OWNNOTE-scout check the footer first' }, { source: 'shared', text: 'Area: We look for Zebrafinch clinics in Kochi' }]))
})
test("board: the specialist has its own few tools and notes, nothing of the user's, and leaves a record", async () => {
  const [first] = lab.model.turns(s => s.board && s.agent === 'scout')
  expect(first!.tools.filter(t => !t.startsWith('kanban_') && !t.startsWith('tool_') && !t.startsWith('workforce_')).sort()).toEqual(['memory', 'web_extract', 'web_search']); expect(personalIn(first!.all)).toEqual([]); expect(first!.all).toContain('OWNNOTE-scout'); expect(first!.all).not.toContain('OWNNOTE-writer')
  expect(lab.sql('SELECT agent, code FROM runs')).toEqual([{ agent: 'scout', code: lab.app.server.monitor.shipped }])
})
test('a specialist learns in a chat: nothing is kept before the user accepts it; then it is there in its next task', async () => {
  const c = await lab.chat('scout'), file = await lab.api.call('POST', `/api/agents/scout/conversations/${c}/attachments?name=criteria.txt`, Buffer.from('ATTACHEDTEXT small clinics only')); lab.model.scripts.teach = [{ tool: 'terminal', args: { command: 'touch ~/escaped' }, force: true }, save('LESSONONE prefer clinics with a booking page'), { tool: 'workforce_share', args: { title: 'Tip', text: 'Old websites are the best leads' } }]; await lab.say(c, 'SCRIPT:teach', 'scout', [file.id]); expect(scriptTurn('teach').all).toContain('ATTACHEDTEXT')
  expect(personalIn(scriptTurn('teach').all)).toEqual([]); expect(existsSync(lab.hermes.home + '/escaped')).toBe(false); expect(lab.memory('scout')).not.toContain('LESSONONE'); const { proposals } = await lab.api.get('/api/memory-proposals')
  expect(proposals).toMatchObject([{ owner: 'scout', change: 'add', text: 'LESSONONE prefer clinics with a booking page' }, { owner: 'shared', agentId: 'scout', title: 'Tip' }]); expect((await lab.api.get('/api/memories/shared')).memories.map((m: any) => m.title)).toEqual(['Area'])
  expect(await lab.api.post('/api/memory-proposals', { accept: true, items: proposals.map((p: any) => ({ id: p.id, digest: p.digest })) })).toEqual({ done: 2, failed: [] }); expect(lab.memory('scout')).toContain('LESSONONE'); expect((await lab.api.get('/api/memories/scout')).memories.map((m: any) => m.kind)).toEqual(expect.arrayContaining(['note', 'search']))
  expect(lab.memory('default')).not.toContain('LESSONONE'); expect(lab.memory('writer')).not.toContain('LESSONONE')
})
test('memories are corrected and deleted in the app, and the change reaches a chat that is open', async () => {
  const c = await lab.chat('scout'); await lab.say(c, 'hello', 'scout'); const find = async (word: string) => (await lab.api.get('/api/memories/scout')).memories.find((m: any) => m.text.includes(word))
  await lab.api.patch(`/api/memories/scout/${(await find('LESSONONE')).id}`, { text: 'LESSONNEW prefer clinics without a booking page' }); expect(lab.memory('scout')).toContain('LESSONNEW'); await lab.say(c, 'ASKAGAIN', 'scout'); expect(lab.model.turns(s => s.prompt.includes('ASKAGAIN')).at(-1)!.all).toContain('LESSONNEW')
  await lab.api.delete(`/api/memories/scout/${(await find('LESSONNEW')).id}`); expect(lab.memory('scout')).not.toContain('LESSON')
})
test('terminal: works as always, never locks, and does not show workforce content', async () => {
  lab.model.scripts.tty = everyday('TTYFACT'); await lab.terminal('SCRIPT:tty'); const [before, found, after] = lab.model.results('tty'), first = scriptTurn('tty')
  expect(first.tools).toContain('terminal'); expect(boardTools(first.tools)).toEqual([]); expect(first.tools).not.toContain('workforce_search'); expect(before).toContain('HELLO-BEFORE'); expect(found).toContain('Open the Workforce app'); expect(found).not.toContain('campaign'); expect(after).toContain('HELLO-AFTER'); expect(lab.memory('default')).toContain('TTYFACT')
})
test('an ordinary app chat with Main Hermes: all its tools, as in the terminal', async () => {
  const c = await lab.chat('default', false); lab.model.scripts.plain = everyday('PLAINFACT'); await lab.say(c, 'SCRIPT:plain'); const [before, found, after] = lab.model.results('plain'), first = scriptTurn('plain')
  expect(first.tools).toContain('terminal'); expect(first.all).not.toContain('In this chat you lead a team'); expect(before).toContain('HELLO-BEFORE'); expect(found).toContain('Open the Workforce app'); expect(after).toContain('HELLO-AFTER'); expect(lab.memory('default')).toContain('PLAINFACT')
})
test('Main Hermes has the same tools in the terminal, in an ordinary chat and in a chat for the team, which only adds the team', () => {
  const [terminal, plain, team] = ['tty', 'plain', 'plan'].map(s => scriptTurn(s).tools.toSorted()); expect(plain).toEqual(expect.arrayContaining(terminal!.filter(t => !['clarify'].includes(t)))); expect(team!.filter(t => plain!.includes(t))).toEqual(plain)
  console.log('MAIN HAS', plain!.length, 'TOOLS; THE TEAM ADDS', team!.filter(t => !plain!.includes(t)).join(' ') || 'nothing that is offered by name')
})
test('Telegram: the same, and what it saves is known in an app chat that is already open', async () => {
  const c = await lab.chat(); await lab.say(c, 'opening'); lab.model.scripts.tg = everyday('TGFACT'); telegram.say('SCRIPT:tg'); await until(() => lab.model.results('tg').length >= 4, 25_000)
  const [before, found, after] = lab.model.results('tg'), first = scriptTurn('tg'); expect(first.tools).toContain('terminal'); expect(boardTools(first.tools)).toEqual([]); expect(before).toContain('HELLO-BEFORE'); expect(found).toContain('Open the Workforce app'); expect(after).toContain('HELLO-AFTER'); expect(first.all).toContain('TTYFACT')
  await until(() => lab.memory('default').includes('TGFACT')); await lab.say(c, 'ASKFACT'); const s = lab.model.turns(x => x.prompt.includes('ASKFACT')).at(-1)!; expect(s.all).toContain('TGFACT'); expect(s.all).not.toContain('SCRIPT:tg'); expect(s.tools).toContain('terminal')
})
test("groups: every agent speaks without tools, specialists with their own notes, and nothing of the user's", async () => {
  const from = lab.model.seen.length
  lab.model.group = s => /the lead of this room/.test(s.prompt) ? { text: '{"assign": ["default", "scout"]}' } : s.results.length ? { text: `it said ${s.results.at(-1)}` } : { tool: 'terminal', args: { command: 'touch ~/escaped-group' }, force: true }
  const g = await lab.group(); await lab.api.post(`/api/groups/${g}/messages`, { requestId: id(), text: 'What do you all think?' })
  await until(async () => { const s = await lab.api.get(`/api/groups/${g}`); return s.latestSeq > 3 && !s.working }, 40_000)
  const turns = lab.model.turns(s => lab.model.seen.indexOf(s) >= from && /What do you all think/.test(s.all))
  expect(turns.length).toBeGreaterThanOrEqual(2); for (const t of turns) { expect(t.tools).toEqual([]); expect(personalIn(t.all)).toEqual([]); expect(t.all).not.toMatch(/TGFACT|TTYFACT/) } expect(turns.some(t => t.all.includes('OWNNOTE-scout'))).toBe(true)
  expect(existsSync(lab.hermes.home + '/escaped-group')).toBe(false)
})
test("a group of the user's own, without specialists: Main Hermes is as Hermes makes it", async () => {
  const members = (...ids: string[]) => ids.map(x => ({ member_id: x, profile: x, handle: x, display_name: x })), said = (text: string) => lab.model.turns(s => s.agent === 'default' && s.all.includes(text) && !/the lead of this room/.test(s.prompt)).at(-1)
  lab.model.group = s => s.agent === 'default' && /OWNGROUP/.test(s.prompt) && !s.results.length && s.tools.some(t => /terminal|tool_call/.test(t)) ? { tool: 'terminal', args: { command: 'touch ~/made-in-own-group' } } : { text: 'fine' }; await lab.direct('groups.create', { room_id: 'family', name: 'Family', members: members('default', 'friend') })
  const say = async (text: string) => { await lab.direct('groups.send', { room_id: 'family', event_id: id(), payload: { thread_id: id(), text } }); await until(() => !!said(text), 40_000); return said(text)! }
  const turn = await say('@default OWNGROUP dinner?'); expect(personalIn(turn.all)).toContain('personality'); console.log('OWN GROUP TOOLS', turn.tools.join(' ') || 'none'); expect(lab.sql("SELECT session FROM rooms WHERE session='room:family'")).toEqual([])
  expect(lab.sql("SELECT session FROM rooms WHERE session LIKE 'room:wf-%'").length).toBeGreaterThan(0)
})
