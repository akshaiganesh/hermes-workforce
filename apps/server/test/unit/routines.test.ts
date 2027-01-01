/** Work on a schedule: made on hold, known to the guard before it can run, and stopped with everything else. */
import { afterEach, beforeEach, expect, test } from 'vitest'
import { Routines } from '../../src/routines.ts'
import { Crew } from '../support/crew.ts'

let crew: Crew, routines: Routines, jobs: Map<string, any>
const calls = () => crew.hermes.calls.map(c => c.method).filter(m => m.includes('/api/cron'))
beforeEach(async () => {
  crew = new Crew(undefined, 'auto'); await crew.monitor.check(); jobs = new Map(); routines = new Routines(crew.hermes as any, crew.activity, crew.monitor, async () => ['web', 'kanban'])
  const answer = crew.hermes.http.bind(crew.hermes)
  crew.hermes.http = (async (method: string, path: string, body?: any, profile?: string) => {
    if (!path.startsWith('/api/cron/jobs')) return answer(method, path, body)
    crew.hermes.calls.push({ method: `${method} ${path}`, params: body ?? {} } as any)
    const [, a, b] = /jobs(?:\/([^/?]+))?(?:\/([^/?]+))?/.exec(path)!, job = jobs.get(a ?? '')
    if (method === 'GET' && !a) return [...jobs.values()].filter(j => path.endsWith(`=${j.profile}`))
    if (a === 'paused') { const id = `job-${b}`; if (!jobs.has(id)) jobs.set(id, { id, profile, ...body, schedule: { kind: 'cron', expr: body.schedule }, enabled: false, state: 'paused' }); return jobs.get(id) }
    if (b === 'resume') { expect(crew.sql('SELECT job FROM routines').map(r => r.job)).toContain(a); return Object.assign(job, { enabled: true, state: 'scheduled' }) }
    if (b === 'pause') return Object.assign(job, { enabled: false, state: 'paused' })
    if (method === 'DELETE') { jobs.delete(a!); return { ok: true } }
    if (method === 'PUT') return Object.assign(job, body.updates, body.updates.schedule ? { schedule: { expr: body.updates.schedule } } : {})
    return {}
  }) as any
})
afterEach(() => crew.stop())
const input = { requestId: 'r1', agentId: 'scout', name: 'Morning news', prompt: 'Look for news', schedule: '0 9 * * *' }

test('it is made on hold, told to the guard, and only then switched on; the same request makes one', async () => {
  const r = await routines.create(input); expect(r).toMatchObject({ agentId: 'scout', name: 'Morning news', schedule: '0 9 * * *', on: true }); expect(crew.sql('SELECT job, agent FROM routines')).toEqual([{ job: 'job-r1', agent: 'scout' }])
  await routines.create(input); expect(await routines.list()).toHaveLength(1); expect(crew.activity.page({ limit: 9 }).items.filter(i => i.kind === 'routine.created')).toHaveLength(1)
})
test("Hermes's other scheduled jobs are neither shown nor touched", async () => {
  jobs.set('private', { id: 'private', profile: 'default', name: 'private' }); await routines.create({ ...input, agentId: 'default' }); expect((await routines.list()).map(r => r.name)).toEqual(['Morning news'])
  for (const act of [() => routines.pause('private'), () => routines.runs('private'), () => routines.change('private', { name: 'x' })]) await expect(act()).rejects.toThrow('does not exist'); await routines.remove('private').catch(() => {}); expect(jobs.has('private')).toBe(true)
})
test('Main Hermes can give the team work in its routine, and the chat of the run counts as one for the team', async () => {
  const { id } = await routines.create({ ...input, agentId: 'default' }); expect(jobs.get(id).enabled_toolsets).toEqual(['web', 'kanban']); crew.sql('INSERT INTO scheduled VALUES(?, ?)', 'local-a', id); crew.sql("INSERT INTO scheduled VALUES('local-b', 'private')"); expect(crew.monitor.isWorkforceChat('local-a')).toBe(true); expect(crew.monitor.isWorkforceChat('local-b')).toBe(false)
})
test('a specialist gets only the tools of its role in a scheduled run, also after somebody changed the job', async () => {
  const { id } = await routines.create(input); expect(jobs.get(id).enabled_toolsets).toEqual(['web', 'memory', 'workforce']); jobs.get(id).enabled_toolsets = ['hermes-cli']; await routines.look(); expect(jobs.get(id).enabled_toolsets).toEqual(['web', 'memory', 'workforce'])
})
test('not for an agent that is switched off, and not while the guard is unwell', async () => {
  crew.monitor.setMember({ ...crew.monitor.members().find(m => m.id === 'scout')!, active: false }); await expect(routines.create(input)).rejects.toThrow(); crew.breakGuard(); await expect(routines.create({ ...input, agentId: 'default' })).rejects.toThrow(); expect(calls()).toEqual([])
})
test('the big stop ends the runs; pausing, changing and deleting reach Hermes', async () => {
  const { id } = await routines.create(input); await routines.stopAll(); expect(calls().at(-1)).toContain(`/${id}/cancel`); expect((await routines.pause(id)).on).toBe(false); expect(await routines.change(id, { schedule: 'every 2h' })).toMatchObject({ schedule: 'every 2h' })
  await routines.remove(id); expect(jobs.size).toBe(0); expect(await routines.list()).toEqual([]); expect(crew.sql('SELECT * FROM routines')).toEqual([])
})
test('a finished and a failed run each give one line in the activity log', async () => {
  const { id } = await routines.create(input); Object.assign(jobs.get(id), { last_run_at: '2027-01-02T09:00:00Z', last_status: 'ok' }); await routines.look(); await routines.look(); Object.assign(jobs.get(id), { last_run_at: '2027-01-03T09:00:00Z', last_status: 'error', last_error: 'no model' }); await routines.look()
  expect(crew.activity.page({ limit: 9 }).items.map(i => i.text)).toEqual(['Routine did not work: Morning news. no model', 'Routine finished: Morning news', 'Routine made: Morning news'])
})
test('a routine that something else wrote into the guard is removed, and a lost one is put back', async () => {
  const { id } = await routines.create(input); crew.sql("INSERT INTO routines VALUES('planted', 'scout')"); crew.sql('DELETE FROM routines WHERE job = ?', id); await crew.monitor.check(); expect(crew.sql('SELECT job FROM routines')).toEqual([{ job: id }])
})
test('the old name of a time zone, as browsers give it, becomes the one Hermes knows', async () => {
  const { id } = await routines.create({ ...input, timezone: 'Asia/Calcutta' }); expect(jobs.get(id).timezone).toBe('Asia/Kolkata'); await routines.change(id, { timezone: 'Europe/Kiev' }); expect(jobs.get(id).timezone).toBe('Europe/Kyiv'); await routines.change(id, { name: 'x', timezone: 'Europe/Berlin' }); expect(jobs.get(id).timezone).toBe('Europe/Berlin')
})
