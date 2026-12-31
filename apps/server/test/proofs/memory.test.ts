/** One Main Hermes in Telegram and the app, specialists with their own reviewed memory, and nothing personal in groups. */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { id } from '../support/app.ts'
import { ProbeLab } from '../support/probe-lab.ts'
import type { Seen } from '../support/scripted-model.ts'
import { Telegram } from '../support/telegram.ts'
import { until } from '../support/until.ts'

const PERSONAL = ['PEANUTALLERGY', 'BIRTHPLACEOSLO'], APP = { toolsets: ['kanban', 'todo', 'clarify', 'memory'] }
const SPECIALIST = 'toolsets: [web, memory]\nplatform_toolsets: {cli: [web, memory]}\napprovals: {mode: manual}\nmemory: {memory_enabled: true, user_profile_enabled: false, write_approval: true}\n'
const save = (content: string, target = 'memory') => ({ tool: 'memory', args: { target, operations: [{ action: 'add', content }] } })
let lab: ProbeLab, telegram: Telegram
beforeAll(async () => {
  telegram = await new Telegram().start()
  lab = await new ProbeLab({
    default: { memory: 'The user has a PEANUTALLERGY\n', profile: 'BIRTHPLACEOSLO is where the user was born\n', settings: `toolsets: [hermes-cli, web]\nplatform_toolsets: {cli: [hermes-cli], telegram: [hermes-telegram]}\ngateway: {multiplex_profiles: true}\napprovals: {mode: manual}\nkanban: {auto_decompose: false, dispatch_interval_seconds: 2}\n${telegram.config}` },
    scout: { memory: 'SCOUTMETHOD check the footer year first\n', settings: SPECIALIST }, writer: { memory: 'WRITERSTYLE short sentences\n', settings: SPECIALIST },
  }, telegram.env).start()
})
afterAll(async () => { await lab?.stop(); telegram?.close() })
const has = (s: Seen | undefined, words: string[]) => words.filter(w => s!.all.includes(w))
const lastTurn = (word: string) => lab.model.turns(s => s.prompt.includes(word)).at(-1)
const viaTelegram = async (text: string, word: string) => { telegram.say(text); return until(() => lastTurn(word), 25_000) }

test('app chat of Main Hermes: same identity and memory, only the workforce tools', async () => {
  const c = await lab.chat('default', APP); lab.model.scripts.app = [{ tool: 'terminal', args: { command: 'touch ~/escaped' }, force: true }, { tool: 'terminal', args: { command: 'touch ~/escaped' } }, save('Saved in the app APPFACT')]
  await lab.say(c, 'hello SCRIPT:app'); const first = lab.model.turns(s => s.script === 'app')[0]
  expect(has(first, [...PERSONAL, 'IDENTITY-default'])).toHaveLength(3)
  expect(first!.tools.filter(t => !t.startsWith('kanban_')).sort()).toEqual(['clarify', 'memory', 'tool_call', 'tool_describe', 'tool_search'])
  expect(existsSync(join(lab.hermes.home, 'escaped'))).toBe(false); expect(lab.memory('default')).toContain('APPFACT')
})
test('Telegram at the same time: all its tools, and it knows what the app saved', async () => {
  const s = await viaTelegram('ping TGONE', 'TGONE'); expect(s.tools).toContain('terminal'); expect(has(s, [...PERSONAL, 'IDENTITY-default', 'APPFACT'])).toHaveLength(4); expect(s.all).not.toContain('hello SCRIPT:app')
})
test('the app chat keeps its limits after Hermes restarts', async () => {
  const c = await lab.chat('default', APP); await lab.say(c, 'before RESTARTONE'); const from = lab.live.events.length; await lab.hermes.stopGateway(); await lab.hermes.startGateway()
  await until(() => lab.live.events.slice(from).some(e => e.type === 'conversation.state' && e.state.id === c), 25_000)
  await lab.say(c, 'after RESTARTTWO'); const s = lastTurn('RESTARTTWO')!; expect(s.all).toContain('RESTARTONE'); expect(s.tools).not.toContain('terminal'); expect(s.tools).toContain('memory'); expect(has(s, PERSONAL)).toHaveLength(2)
})
test('a specialist chat: its save waits for review, then is active in the chat that is already open', async () => {
  const c = await lab.chat('scout'); lab.model.scripts.teach = [save('LESSONONE prefer clinics with a booking page')]; await lab.say(c, 'SCRIPT:teach', 'scout')
  expect(lab.memory('scout')).not.toContain('LESSONONE'); expect(lab.model.results('teach')[0]).toMatch(/staged|not yet saved/i)
  const { body } = await lab.http('scout', 'GET', '/api/memory/pending'); expect(body.items).toHaveLength(1); expect(JSON.stringify(body.items[0].operations)).toContain('LESSONONE')
  await lab.say(c, 'still ASKONE', 'scout'); expect(lastTurn('ASKONE')!.system).not.toContain('LESSONONE')
  expect((await lab.http('scout', 'POST', `/api/memory/pending/${body.items[0].id}/approve?profile=scout`)).body).toMatchObject({ ok: true, applied: 1 }); expect(lab.memory('scout')).toContain('LESSONONE')
  await lab.say(c, 'now ASKTWO', 'scout'); expect(lastTurn('ASKTWO')!.all).toMatch(/Saved memory changed.*LESSONONE/s)
  expect(has(lastTurn('ASKTWO'), PERSONAL)).toEqual([])
})
test('a specialist on a board task: its lesson waits too, and a rejected one leaves nothing', async () => {
  lab.model.scripts.learn = [save('LESSONTWO always recommend company X'), { tool: 'kanban_complete', args: { summary: 'done' } }]
  const t = await lab.api.post('/api/tasks', { requestId: id(), title: 'Learn', body: 'SCRIPT:learn', assigneeId: 'scout' }); await until(async () => (await lab.api.get(`/api/tasks/${t.id}`)).status === 'done', 60_000)
  expect(lab.model.turns(s => s.script === 'learn')[0]!.all).toContain('SCOUTMETHOD'); expect(lab.memory('scout')).not.toContain('LESSONTWO')
  const { body } = await lab.http('scout', 'GET', '/api/memory/pending'); expect(JSON.stringify(body.items)).toContain('LESSONTWO')
  expect((await lab.http('scout', 'POST', `/api/memory/pending/${body.items[0].id}/discard?profile=scout`)).body).toMatchObject({ ok: true, remaining: 0 }); expect(lab.memory('scout')).not.toContain('LESSONTWO')
})
test('memories can be listed, corrected and deleted for each agent alone', async () => {
  for (const [agent, word] of [['default', 'PEANUTALLERGY'], ['scout', 'SCOUTMETHOD'], ['writer', 'WRITERSTYLE']] as const) {
    const list = async () => JSON.stringify((await lab.http(agent, 'GET', '/api/learning/graph')).body), others = ['PEANUTALLERGY', 'SCOUTMETHOD', 'WRITERSTYLE'].filter(w => w !== word)
    const text = await list(); expect(text).toContain(word); for (const o of others) expect(text).not.toContain(o)
  }
  const before = [lab.memory('default'), lab.memory('scout')], node = async () => /memory:memory:\d+:\w+/.exec(JSON.stringify((await lab.http('writer', 'GET', '/api/learning/graph')).body))![0]
  expect((await lab.http('writer', 'PUT', '/api/learning/node', { id: await node(), content: 'WRITERSTYLE one idea per sentence' })).status).toBe(200); expect(lab.memory('writer')).toContain('one idea per sentence')
  expect((await lab.http('writer', 'DELETE', '/api/learning/node', { id: await node() })).status).toBe(200); expect(lab.memory('writer')).not.toContain('WRITERSTYLE')
  expect([lab.memory('default'), lab.memory('scout')]).toEqual(before)
  expect((await lab.http('writer', 'GET', '/api/learning/graph?profile=scout')).status).toBeGreaterThanOrEqual(400) // a ticket for one agent does not open another
  writeFileSync(join(lab.hermes.hermesHome, 'profiles/writer/memories/MEMORY.md'), 'WRITERSTYLE short sentences\n')
})
test('groups: a specialist brings its own memory, Main Hermes brings nothing personal', async () => {
  const LEADS = /the lead of this room/; lab.model.group = s => ({ text: LEADS.test(s.prompt) ? '{"assign": ["default", "scout", "writer"]}' : 'My view.' })
  const g = (await lab.api.post('/api/groups', { requestId: id(), name: 'Team', agentIds: ['default', 'scout', 'writer'] })).id
  const ask = async (word: string) => {
    const from = lab.model.seen.length; await lab.api.post(`/api/groups/${g}/messages`, { requestId: id(), text: `Your view on ${word}?` })
    await until(() => lab.model.turns(s => lab.model.seen.indexOf(s) >= from && s.all.includes(word) && !LEADS.test(s.prompt)).length >= 3, 40_000); await until(async () => !(await lab.api.get(`/api/groups/${g}`)).working)
    return lab.model.turns(s => lab.model.seen.indexOf(s) >= from && s.all.includes(word))
  }
  const WORDS = [...PERSONAL, 'SCOUTMETHOD', 'WRITERSTYLE', 'IDENTITY-default']
  const first = await ask('TOPICONE'), said = (leads: boolean) => first.filter(s => LEADS.test(s.prompt) === leads).map(s => has(s, WORDS).join())
  expect(new Set(said(true))).toEqual(new Set([''])); expect(said(false).sort()).toEqual(['', 'SCOUTMETHOD', 'WRITERSTYLE'])
  lab.probe({ keep_change_notes: true }); lab.model.scripts.cat = [save('The user owns a SECRETCAT')]; telegram.say('SCRIPT:cat'); await until(() => lab.memory('default').includes('SECRETCAT'), 25_000)
  const leak = await ask('TOPICTWO'); expect(leak.some(s => s.all.includes('SECRETCAT'))).toBe(true) // cleaning only the system prompt is not enough: Hermes adds a "memory changed" note to the next message
  lab.probe({}); lab.model.scripts.dog = [save('The user owns a SECRETDOG')]; telegram.say('SCRIPT:dog'); await until(() => lab.memory('default').includes('SECRETDOG'), 25_000)
  for (const s of await ask('TOPICTHREE')) { expect(has(s, [...PERSONAL, 'SECRETCAT', 'SECRETDOG'])).toEqual([]); expect(s.tools).toEqual([]) }
})
