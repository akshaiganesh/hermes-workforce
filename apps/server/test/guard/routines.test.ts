/** Routines: agents work on a schedule while nobody is there, and steps with consequences still wait for the user. The real guard, backend, scheduler and browser in a throwaway Hermes. */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { findEngine } from '../../src/browser/sandbox.ts'
import { id } from '../support/app.ts'
import { Lab, personalIn } from '../support/guarded-lab.ts'
import type { Seen, Step } from '../support/scripted-model.ts'
import { Site } from '../support/site.ts'
import { until } from '../support/until.ts'

const site = new Site(), dir = mkdtempSync(join(tmpdir(), 'wf-routines-'))
let lab: Lab
beforeAll(async () => { await site.start(); lab = await new Lab({ plans: 'auto', botMode: true, interval: 10, browsers: { engine: findEngine()!, dir, stands: site.stands } }).start(); await lab.healthy() })
afterAll(async () => { await lab?.stop(); site.stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) })

const S = () => lab.model.scripts, wait = (ms: number) => new Promise(r => setTimeout(r, ms)), NEVER = '0 0 1 1 *'
const turnsOf = (script: string) => lab.model.turns(s => s.script === script)
const browse = (action: string, args: object = {}): Step => ({ tool: 'workforce_browser', args: { action, ...args } })
const press = (name: string, action = 'click', more: object = {}): Step => (s: Seen) => ({ tool: 'workforce_browser', args: { action, number: Number(new RegExp(`\\[(\\d+)\\] [^\\[]*"${name}`).exec(s.results.at(-1)!.replaceAll('\\\\', '').replaceAll('\\"', '"'))?.[1]), ...more } })
const make = (agentId: string, name: string, script: string, schedule = NEVER) => lab.api.post('/api/routines', { requestId: id(), agentId, name, prompt: `SCRIPT:${script}`, schedule, timezone: 'Asia/Calcutta' })
const now = (r: any) => lab.api.post(`/api/routines/${r.id}/run`), runs = async (r: any) => (await lab.api.get(`/api/routines/${r.id}/runs`)).runs
const decisions = async () => (await lab.api.get('/api/decisions')).decisions
const ended = (r: any, ms = 60_000) => until(async () => { const [run] = await runs(r); return run && !run.running && run.endedAt && run }, ms)

test('a routine runs by itself at its time, asks nobody, and sees nothing personal', async () => {
  S().news = [browse('open', { url: 'http://shop.test/' }), { text: 'NEWSFOUND two new clinics' }]
  const r = await make('scout', 'Clinic news', 'news', 'every 1m'); expect(r).toMatchObject({ agentId: 'scout', on: true, running: false }); expect(r.nextRunAt).toBeGreaterThan(Date.now())
  await until(() => turnsOf('news').length > 0, 150_000) // Hermes looks once a minute, so the first run comes after one to two
  const [turn] = turnsOf('news'); expect(turn!.agent).toBe('scout'); expect(personalIn(turn!.all)).toEqual([])
  expect(turn!.tools.filter(t => /terminal|execute|send_message|delegate|browser_|cron/.test(t))).toEqual([]); expect(await decisions()).toEqual([])
  const run = await ended(r); expect(run).toMatchObject({ text: '' }); expect(JSON.stringify((await lab.api.get(`/api/agents/scout/conversations/${run.conversationId}/messages`)).messages)).toContain('NEWSFOUND')
  expect(await until(async () => (await lab.api.get('/api/routines')).routines.find((x: any) => x.lastRunAt), 20_000)).toMatchObject({ on: true, problem: null }); await lab.api.post(`/api/routines/${r.id}/pause`); expect((await lab.api.get('/api/routines')).routines[0]).toMatchObject({ on: false, nextRunAt: null })
}, 240_000)
test('in a routine, sending a form waits for the user', async () => {
  S().form = [browse('open', { url: 'http://shop.test/form' }), press('Name', 'type', { text: 'Ann' }), press('Go'), { text: 'sent' }]
  const r = await make('scout', 'Weekly form', 'form'); await now(r); const d = await until(async () => (await decisions())[0], 60_000)
  expect(site.got()).toEqual([]); await lab.api.answer(d, { choice: d.choices.at(-1) }); await ended(r); expect(site.got()).toEqual([])
}, 90_000)
test('a routine of Main Hermes gives the team work that starts by itself; a command on this computer does not run by itself', async () => {
  S().do = [{ tool: 'kanban_complete', args: { summary: 'checked', metadata: { problems: [], leads: [] } } }]
  S().weekly = [{ tool: 'kanban_create', args: { title: 'Weekly check', body: 'SCRIPT:do', assignee: 'scout' } }, { tool: 'terminal', args: { command: `touch ${dir}/by-routine` } }, { text: 'started' }]
  const r = await make('default', 'Weekly check', 'weekly'); await now(r); await until(() => turnsOf('do').length > 0, 60_000).catch(() => {})
  const last = turnsOf('weekly').at(-1)!; expect(last.results[1]).toContain('requires approval')
  expect(turnsOf('do')).not.toEqual([]); expect(personalIn(turnsOf('do')[0]!.all)).toEqual([]); expect(existsSync(join(dir, 'by-routine'))).toBe(false)
}, 120_000)
test('Stop ends a running routine, none starts until the user resumes, and deleting one leaves the other scheduled jobs alone', async () => {
  let n = 0; S().long = [() => { n++; return wait(20_000).then(() => browse('open', { url: 'http://shop.test/after-stop' }) as any) }, { text: 'late' }]
  const mine = await lab.app.server.hermes.http<any>('POST', '/api/cron/jobs?profile=default', { prompt: 'private', schedule: NEVER, name: 'PRIVATEJOB', deliver: 'local' }, 'default')
  const r = await make('qualifier', 'Long', 'long'); await now(r); await until(() => n === 1, 60_000); await lab.api.post('/api/workforce/stop'); await ended(r, 30_000)
  await expect(now(r)).rejects.toMatchObject({ status: 503 }); await lab.api.post('/api/workforce/resume'); await lab.healthy(); await wait(22_000); expect(n).toBe(1); expect(site.hits.some(h => h.includes('after-stop'))).toBe(false)
  expect(JSON.stringify((await lab.api.get('/api/routines')).routines)).not.toContain('PRIVATEJOB'); await lab.api.delete(`/api/routines/${r.id}`); expect((await lab.app.server.hermes.http<any[]>('GET', '/api/cron/jobs?profile=default', undefined, 'default')).map(j => j.id)).toContain(mine.id)
}, 150_000)
