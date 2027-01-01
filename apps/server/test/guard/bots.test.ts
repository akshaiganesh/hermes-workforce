/** Agents that work like a team of bots: they write to each other, start work without a plan being approved, run side by side and use their own browsers.
 *  The real guard, the real backend and a real browser in a throwaway Hermes. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { findEngine } from '../../src/browser/sandbox.ts'
import { Lab, personalIn } from '../support/guarded-lab.ts'
import type { Seen, Step } from '../support/scripted-model.ts'
import { Site } from '../support/site.ts'
import { until } from '../support/until.ts'

const site = new Site(), dir = mkdtempSync(join(tmpdir(), 'wf-bots-'))
let lab: Lab
beforeAll(async () => { await site.start(); lab = await new Lab({ plans: 'auto', botMode: true, interval: 10, browsers: { engine: findEngine()!, dir, stands: site.stands } }).start(); await lab.healthy() })
afterAll(async () => { await lab?.stop(); site.stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })

const S = () => lab.model.scripts, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const write = (target: string, message: string, more: object = {}): Step => ({ tool: 'message_agent', args: { target, message, ...more } })
const finish = (summary: string): Step => ({ tool: 'kanban_complete', args: { summary, metadata: { problems: [], leads: [] } } })
const browse = (action: string, args: object = {}): Step => ({ tool: 'workforce_browser', args: { action, ...args } })
const press = (name: string, action = 'click', more: object = {}): Step => (s: Seen) => ({ tool: 'workforce_browser', args: { action, number: Number(new RegExp(`\\[(\\d+)\\] [^\\[]*"${name}`).exec(s.results.at(-1)!.replaceAll('\\\\', '').replaceAll('\\"', '"'))?.[1]), ...more } })
const turnsOf = (script: string) => lab.model.turns(s => s.script === script)
const botChat = async (agent: string): Promise<string> => (await lab.api.post(`/api/agents/${agent}/bot-chat`)).id

test('every agent has its chat for messages, and a specialist sees nothing personal there', async () => {
  const ids = [await botChat('default'), await botChat('scout'), await botChat('writer')]; expect(new Set(ids).size).toBe(3); expect(await botChat('scout')).toBe(ids[1])
  S().look = [{ text: 'here' }]; await lab.live.watch('scout', ids[1]!); await lab.say(ids[1]!, 'SCRIPT:look', 'scout'); const [turn] = turnsOf('look')
  expect(turn!.tools).toContain('message_agent'); expect(personalIn(turn!.all)).toEqual([]); expect(turn!.tools.filter(t => /terminal|execute|send_message|delegate|browser_/.test(t))).toEqual([])
})
test('Main writes to scout, scout asks writer by itself, and the answers come back without the user', async () => {
  S().lead = [write('scout', 'SCRIPT:ask-writer Find a name for the clinic list'), { text: 'asked scout' }]
  S()['ask-writer'] = [write('writer', 'SCRIPT:answer Please suggest a title'), { text: 'asked writer' }]; S().answer = [{ text: 'TITLEIDEA Kochi Smiles' }]
  const main = await botChat('default'); await lab.live.watch('default', main); await lab.say(main, 'SCRIPT:lead'); await until(() => turnsOf('answer').length > 0, 60_000)
  expect(turnsOf('ask-writer')[0]!.agent).toBe('scout'); expect(turnsOf('answer')[0]!.agent).toBe('writer'); expect(personalIn(turnsOf('answer')[0]!.all)).toEqual([])
  await until(() => lab.model.turns(s => s.agent === 'scout' && s.prompt.includes('TITLEIDEA')).length > 0, 60_000); expect((await lab.api.get('/api/decisions')).decisions).toEqual([])
})
test('an exchange between agents ends after four messages, whatever they want', async () => {
  const ring = ['scout', 'writer', 'qualifier', 'hermes', 'scout', 'writer', 'qualifier'], refused: string[] = []
  for (let n = 1; n < ring.length; n++) S()[`ring${n}`] = [write(ring[n]!, `SCRIPT:ring${n + 1} round ${n}`), (s: Seen) => { if (/limit/.test(s.results.at(-1)!)) refused.push(s.results.at(-1)!); return { text: 'over' } }]
  // Hermes counts on for ten minutes after the last message. A word from the user starts it afresh.
  await Promise.all(['writer', 'qualifier', 'default'].map(async a => { const c = await botChat(a); await lab.live.watch(a, c); await lab.say(c, 'hello', a) }))
  const c = await botChat('scout'); await lab.say(c, 'SCRIPT:ring1', 'scout'); await until(() => refused.length, 40_000); await wait(2000)
  expect(refused[0]).toContain('already reached its limit of 4 messages'); expect([2, 3, 4, 5, 6].map(n => turnsOf(`ring${n}`)[0]?.agent)).toEqual(['writer', 'qualifier', 'default', 'scout', undefined])
})
test('three agents work side by side, and the first starts within about ten seconds of being asked for', async () => {
  let atOnce = 0, most = 0; const begun: Record<string, number> = {}
  const slow = (s: Seen) => { begun[s.agent] ??= Date.now(); most = Math.max(most, ++atOnce); return wait(12_000).then(() => { atOnce--; return (s.agent === 'scout' ? finish('done') : { tool: 'kanban_complete', args: { summary: 'done', metadata: { problems: [] } } }) as any }) }
  S().slow = [slow]; S().three = [...['scout', 'qualifier', 'writer'].map((a): Step => ({ tool: 'kanban_create', args: { title: `Side by side ${a}`, body: 'SCRIPT:slow', assignee: a } })), { text: 'started' }]
  const chat = await lab.chat(); let asked = 0; S().three![2] = (() => { asked = Date.now(); return { tool: 'kanban_create', args: { title: 'Side by side writer', body: 'SCRIPT:slow', assignee: 'writer' } } }) as Step
  await lab.say(chat, 'SCRIPT:three'); await until(() => Object.keys(begun).length === 3, 60_000)
  const waits = Object.values(begun).map(t => Math.round((t - asked) / 100) / 10); process.stdout.write(`\nSECONDS FROM ASKED TO WORKING: ${waits.join(' ')}; AT ONCE: ${most}\n`)
  expect(most).toBe(3); expect(Math.min(...waits)).toBeLessThan(15); const { tasks } = await lab.api.get(`/api/goals/${chat}`); await Promise.all(tasks.map((t: any) => lab.reaches(t.id, 'done', 60_000))); expect((await lab.api.get(`/api/goals/${chat}`)).plan).toBeNull()
})
test('a task reads a website in its own browser, and sending a form waits for the user', async () => {
  S().visit = [browse('open', { url: 'http://shop.test/form' }), press('Name', 'type', { text: 'Ann Example' }), press('Message', 'type', { text: 'Please call me back' }), browse('screenshot'), browse('read'), press('Go'), finish('Form sent')]
  S().send = [{ tool: 'kanban_create', args: { title: 'Fill in the form', body: 'SCRIPT:visit', assignee: 'scout' } }, { text: 'started' }]
  const chat = await lab.chat(); await lab.say(chat, 'SCRIPT:send'); const d = await until(async () => (await lab.api.get('/api/decisions')).decisions[0], 60_000)
  expect(JSON.stringify(d)).toContain('Please call me back'); expect(site.got()).toEqual([]); expect((await lab.api.get('/api/browsers')).browsers).toMatchObject([{ agentId: 'scout', open: true }]); await lab.api.answer(d, { choice: d.choices[0] })
  const [task] = (await lab.api.get(`/api/goals/${chat}`)).tasks; await lab.reaches(task.id, 'done'); expect(site.got()).toEqual(['POST /sent name=Ann+Example&message=Please+call+me+back'])
})
test('Stop ends running tasks, answering agents and open browsers, and nothing comes back by itself', async () => {
  const held: string[] = []; S().hold = [(s: Seen) => { held.push(s.agent); return wait(25_000).then(() => browse('open', { url: 'http://shop.test/after-stop' }) as any) }, { text: 'late' }]
  S().busy = [{ tool: 'kanban_create', args: { title: 'Long work', body: 'SCRIPT:hold', assignee: 'qualifier' } }, write('writer', 'SCRIPT:hold go on'), { text: 'started' }]
  const chat = await lab.chat(); await lab.say(chat, 'SCRIPT:busy'); await until(() => held.includes('qualifier'), 60_000); const c = await botChat('writer'); await lab.live.watch('writer', c)
  void lab.api.post(`/api/agents/writer/conversations/${c}/messages`, { requestId: crypto.randomUUID(), text: 'SCRIPT:hold', attachmentIds: [] }); await until(() => held.includes('writer'), 20_000)
  await lab.api.post('/api/workforce/stop'); await until(async () => !(await lab.api.get('/api/browsers')).browsers.some((b: any) => b.open), 15_000)
  const [task] = (await lab.api.get(`/api/goals/${chat}`)).tasks; expect((await lab.reaches(task.id, ['blocked', 'triage'])).state).toBe('stopped'); await until(async () => !(await lab.api.post('/api/agents/writer/bot-chat')).running, 15_000)
  await lab.api.post('/api/workforce/resume'); await lab.healthy(); const n = held.length; await wait(12_000); expect(held.length).toBe(n); expect(site.hits.some(h => h.includes('after-stop'))).toBe(false)
})
