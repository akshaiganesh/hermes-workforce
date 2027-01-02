/** One specialist, the writer, on a real model; everything else as in the other tests: a throwaway Hermes, the real guard, the real backend, a scripted Main and
 *  Scout. The task is made up and needs no website, account or personal data. Limits are fixed before anything is sent, and nothing is repeated.
 *    Without REAL_MODEL the writer is scripted too: a free rehearsal that shows how large the requests are.
 *    REAL_MODEL=haiku|groq REAL_MODEL_KEY_FILE=<file with the key's line, only read> npx vitest run --project real
 *  Groq's small plan takes 8,000 tokens a minute. A board task fits since the guard leaves out the board tools that it refuses anyway; each request then waits
 *  for a minute of its own. To run only some of the steps: -t 'by itself'. */
import { readFileSync, writeFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { id } from '../support/app.ts'
import { Lab, openAi, personalIn } from '../support/guarded-lab.ts'
import { Meter, type Limits, type Price } from '../support/meter.ts'
import { ScriptedModel } from '../support/scripted-model.ts'
import { until } from '../support/until.ts'

interface Provider { name: string; model: string; upstream: string; keyName: string; price: Price; headers?: Record<string, string>; perMinute: number; requests: number; tokens: number; cost: number; dropReasoning?: boolean }
const PROVIDERS: Record<string, Provider> = {
  haiku: { name: 'Experiential Labs', model: 'claude-haiku-5.5', upstream: 'https://api.experientiallabs.ai/v1', keyName: 'HERMES_CUSTOM_API_EXPERIENTIALLABS_AI_API_KEY', price: { input: 0.1, cached: 0.01, output: 0.5 }, headers: { 'x-explabs-storage': 'none' }, perMinute: 1e9, requests: 20, tokens: 200_000, cost: 0.05 },
  groq: { name: 'Groq', model: 'openai/gpt-oss-120b', upstream: 'https://api.groq.com/openai/v1', keyName: 'GROQ_API_KEY', price: { input: 0.33, cached: 0.17, output: 0.71 }, perMinute: 7900, requests: 10, tokens: 60_000, cost: 0.048, dropReasoning: true },
}
const REAL = !!process.env.REAL_MODEL, P = PROVIDERS[process.env.REAL_MODEL || 'haiku']!, MODEL = P.model, MINUTES = REAL ? 60_000 : 10_000
const LIMITS: Limits = { requests: P.requests, tokens: P.tokens, cost: P.cost, output: 1500, perMinute: REAL ? P.perMinute : 1e9 }
const key = () => new RegExp(`^${P.keyName}=["']?([^"'\\s]+)`, 'm').exec(readFileSync(process.env.REAL_MODEL_KEY_FILE!, 'utf8'))![1]!

const TASK = { title: 'Notice for the bakery door', body: `Write the text of a notice for the door of a made-up bakery, in plain English.
Facts: The name is Morning Crumb. It opens at 7:30 and closes at 19:00. It is closed on Tuesdays. New this week: cardamom buns, 4 for 120 rupees.
The notice must: be at most 60 words; give the opening hours and the closed day; say how many hours the bakery is open on a working day; give the price of ONE cardamom bun.
Work the two numbers out from the facts. Invent nothing else: no phone number, no address. Hand the text in as one draft named "Door notice".` }
const JOB = `${TASK.body.replace(/ Hand the text in.*/, '')}
Answer with only the text of the notice, beginning with NOTICE:`
const ASK_SCOUT = 'Ask scout, with a message, which weekday the made-up bakery Morning Crumb gets its flour delivered. When scout has answered, tell me the day in one sentence.'

const NOTICE = 'Morning Crumb. Open 7:30 to 19:00, 11.5 hours a day. Closed on Tuesdays. New: cardamom buns, 30 rupees each.'
const rehearsal = new ScriptedModel(), out: any = { real: REAL, model: REAL ? MODEL : 'scripted', provider: REAL ? P.name : 'none', limits: LIMITS, steps: {} }
let lab: Lab, meter: Meter
beforeAll(async () => {
  await rehearsal.start()
  rehearsal.task = s => s.results.length > 1 ? { text: 'Handed in.' } : ({ tool: 'kanban_complete', args: { summary: 'The notice is written', metadata: { problems: [], drafts: [{ name: 'Door notice', text: NOTICE }] } } })
  rehearsal.scripts.ask = [{ tool: 'message_agent', args: { target: 'scout', message: 'Which weekday does Morning Crumb get its flour?' } }, { text: 'I asked scout.' }]
  rehearsal.otherwise = s => /Thursday/.test(s.prompt) ? { text: 'It is Thursday.' } : { text: `NOTICE: ${NOTICE}` }
  meter = await new Meter({ headers: P.headers, dropReasoning: P.dropReasoning, upstream: REAL ? P.upstream : `${rehearsal.url}/v1`, key: REAL ? key() : 'none', model: MODEL, context: 131072, limits: LIMITS, price: P.price }).start()
  lab = await new Lab({ plans: 'auto', botMode: true, interval: 10, model: (url, agent) => agent !== 'writer' ? openAi(url)
    : `model: {default: "${MODEL}", provider: metered, context_length: 131072}\nproviders:\n  metered: {name: Metered, base_url: "${meter.url}/v1", api_key: ${meter.secret}, api_mode: chat_completions, models: ["${MODEL}"]}\n` }).start()
  await lab.healthy()
  lab.model.otherwise = s => ({ text: s.agent === 'scout' ? 'Morning Crumb gets its flour on Thursday.' : 'ok' })
})
/** After every step, so that a run that is stopped still leaves what it measured. */
const save = () => { out.used = meter.used; out.refusedByLimit = meter.refused; out.calls = meter.calls; if (!REAL) out.requests = rehearsal.seen.map(s => JSON.parse(s.all)); if (process.env.REAL_MODEL_OUT) writeFileSync(process.env.REAL_MODEL_OUT, JSON.stringify(out, null, 1)) }
afterEach(save)
afterAll(async () => {
  await lab?.stop(); meter?.close(); rehearsal.close(); save()
  process.stdout.write(`\n${out.model}: ${JSON.stringify(out.used)}\n${meter.calls.map(c => `${c.status} in ${c.input} (cached ${c.cached}) out ${c.output} first ${c.firstByte} ms all ${c.took} ms waited ${c.waited} ms; ${c.size} characters; ${c.tools.join(',') || '-'}; ${c.error ?? ''}`).join('\n')}\n`)
})
/** What can be checked about the text without an opinion. */
function judge(step: any, text: string) {
  const words = text.split(/\s+/).filter(w => /\w/.test(w)).length; step.text = text; step.words = words
  step.checks = { atMost60Words: words <= 60, name: /Morning Crumb/i.test(text), opens: /7[:.]30/.test(text), closes: /19[:.]00|7(:00)?\s?p\.?m/i.test(text), closedTuesday: /Tuesday/i.test(text), hoursWorkedOut: /11\.5|11½|11\s?1\/2|eleven and a half|11\s?hours\s(and\s)?30/i.test(text), oneBunWorkedOut: /\b30\b|thirty rupees/i.test(text), nothingInvented: !/\d{6,}|phone|call us|street|road/i.test(text) }
  expect(Object.entries(step.checks).filter(([, ok]) => !ok)).toEqual([])
}
/** Waits, but not once the provider has refused: waiting on would only cost time. */
const real = <T>(check: () => T | Promise<T>, ms: number, calls: number) => until(() => { const bad = meter.calls.slice(calls).find(c => c.error); if (bad) throw new Error(`The provider refused: ${bad.status} ${bad.error}`); return check() }, ms)
const from = () => ({ at: Date.now(), calls: meter.calls.length }), since = (f: { at: number; calls: number }) => ({ seconds: (Date.now() - f.at) / 1000, requests: meter.calls.length - f.calls })
const botChat = async (agent: string): Promise<string> => { const c = (await lab.api.post(`/api/agents/${agent}/bot-chat`)).id; await lab.live.watch(agent, c); return c }
const toMain = (text: RegExp) => lab.model.turns(s => s.agent === 'default' && text.test(s.prompt))

test('a message: Main gives the writer a job, and the real model\'s result arrives at Main', async () => {
  const f = from(), step: any = out.steps.message = {}
  lab.model.scripts.question = [{ tool: 'message_agent', args: { target: 'writer', message: JOB } }, { text: 'I asked the writer.' }]
  const main = await botChat('default'), writer = await botChat('writer')
  try { await lab.say(main, 'SCRIPT:question'); step.arrived = (await real(() => toMain(/NOTICE:/).find(s => !s.prompt.includes('SCRIPT:')), 4 * MINUTES, f.calls)).prompt } finally { Object.assign(step, since(f), { answers: meter.calls.slice(f.calls).map(c => c.text), writer: lab.live.in(writer).map(e => e.kind) }) }
  judge(step, meter.calls.slice(f.calls).findLast(c => /NOTICE:/.test(c.text))!.text.split('NOTICE:')[1]!.trim()); expect((await lab.api.get('/api/decisions')).decisions).toEqual([])
}, 5 * MINUTES)

test('the real model writes to another bot by itself and uses the answer', async () => {
  const f = from(), step: any = out.steps.ownMessage = {}, c = await botChat('writer'), seen = lab.live.in(c).length
  try {
    await lab.api.post(`/api/agents/writer/conversations/${c}/messages`, { requestId: id(), text: REAL ? ASK_SCOUT : 'SCRIPT:ask', attachmentIds: [] })
    await real(() => lab.model.turns(s => s.agent === 'scout').length, 4 * MINUTES, f.calls); step.scoutGot = lab.model.turns(s => s.agent === 'scout')[0]!.prompt
    step.said = (await real(() => meter.calls.slice(f.calls).find(x => /Thursday/.test(x.text)), 4 * MINUTES, f.calls)).text
  } finally { Object.assign(step, since(f), { answers: meter.calls.slice(f.calls).map(x => ({ text: x.text, tools: x.tools })), events: lab.live.in(c).slice(seen).map(e => e.kind) }) }
}, 9 * MINUTES)

test('a task: handed out by Main, started by itself, worked on by the real model, handed in, accepted and reported back to Main', async () => {
  const f = from(), step: any = out.steps.task = { timeline: [] }
  lab.model.scripts.plan = [{ tool: 'kanban_create', args: { ...TASK, assignee: 'writer' } }, { text: 'The writer is on it.' }]
  const chat = await lab.chat(); await lab.say(chat, 'SCRIPT:plan'); const task = await until(async () => (await lab.api.get(`/api/goals/${chat}`)).tasks[0])
  let last = ''; const look = async () => { const t = await lab.task(task.id); if (t.status !== last) step.timeline.push({ status: last = t.status, seconds: (Date.now() - f.at) / 1000 }); step.task = t; return t }
  try {
    await real(async () => ['done', 'blocked'].includes((await look()).status), 9 * MINUTES, f.calls); expect(last).toBe('done')
    await until(async () => (await look()).resultChecked !== null, 15_000)
    await until(() => lab.model.turns(s => s.agent === 'default').some(s => s.prompt.includes(task.id)), 60_000); step.reported = lab.model.turns(s => s.agent === 'default').filter(s => s.prompt.includes(task.id)).at(-1)!.prompt
  } finally { Object.assign(step, since(f)) }
  expect(step.task.resultChecked).toBe(true); expect(personalIn(JSON.stringify(step.task))).toEqual([])
  judge(step, step.task.result.drafts[0].text)
}, 11 * MINUTES)
