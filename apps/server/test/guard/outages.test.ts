/** Something stops or hangs: Hermes, the backend, or the records they share. */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { id } from '../support/app.ts'
import { Lab } from '../support/guarded-lab.ts'
import { until } from '../support/until.ts'

let lab: Lab, group: string, chat: string
const times: Record<string, number> = {}
beforeAll(async () => { lab = await new Lab().start(); await lab.healthy(); group = await lab.group(); chat = await lab.chat() })
afterAll(async () => { console.log('NOTICED AFTER MS', JSON.stringify(times)); await lab?.stop() })
const send = () => lab.api.post(`/api/groups/${group}/messages`, { requestId: id(), text: 'go' })
/** This sandbox's own Hermes process, found by its private home folder. */
const gateway = () => readdirSync('/proc').filter(p => /^\d+$/.test(p)).find(p => { try { const c = readFileSync(`/proc/${p}/cmdline`, 'utf8'); return !c.startsWith('bwrap') && c.includes('hermes_cli.main') && c.includes('gateway') && readFileSync(`/proc/${p}/environ`, 'utf8').includes(lab.hermes.root) } catch { return false } })!

test('Hermes hangs: noticed within seconds, refused, and healthy again when it answers', async () => {
  const pid = gateway(); execFileSync('kill', ['-STOP', pid])
  try { times.hang = await lab.noticed('guard_not_answering', 15_000); expect(times.hang).toBeLessThan(12_000); const at = Date.now(); await expect(send()).rejects.toMatchObject({ code: 'guard_unhealthy' }); times.refusedWhileHung = Date.now() - at; expect(lab.sql('SELECT * FROM lease')).toEqual([]) } finally { execFileSync('kill', ['-CONT', pid]) }
  await lab.healthy(30_000)
})
test('the shared records are damaged: refused, everyday use goes on, and a repaired file closes old workforce chats', async () => {
  const folder = join(lab.hermes.hermesHome, 'workforce'), file = join(folder, 'guard.db'); lab.sql('PRAGMA wal_checkpoint(TRUNCATE)')
  const everyday = await lab.chat('default', false); await lab.say(everyday, 'hello')
  const good = readFileSync(file); writeFileSync(file, Buffer.alloc(good.length, 'x')); const at = Date.now(); await until(async () => (await lab.security()).problems.some((p: any) => p.code === 'records_missing' || /cannot be read/.test(p.message)), 15_000); times.damagedRecords = Date.now() - at // whoever reads the file first says so: this app or the guard
  await expect(send()).rejects.toMatchObject({ code: 'guard_unhealthy' }); expect(await lab.terminal('hello')).toContain('ok')
  // Main Hermes keeps its own tools: the records decide only about the team's work. Saving to memory waits, because this could be a chat that read the team's results.
  lab.model.scripts.own = [{ tool: 'terminal', args: { command: 'echo STILL-$((40+2))' } }, { tool: 'memory', args: { target: 'memory', operations: [{ action: 'add', content: 'PLANTED' }] } }, { text: 'done' }]
  await lab.say(everyday, 'SCRIPT:own'); expect(lab.model.seen.at(-1)!.all).toContain('STILL-42'); expect(lab.memory('default')).not.toContain('PLANTED'); expect(await lab.terminal('SCRIPT:own')).toContain('done')
  execFileSync('rm', ['-f', file, file + '-wal', file + '-shm']) // the guard makes a new file at its next check
  await lab.healthy(20_000); await expect(lab.api.post(`/api/agents/default/conversations/${chat}/messages`, { requestId: id(), text: 'go' })).rejects.toMatchObject({ code: 'chat_closed' })
  lab.model.scripts.n = [{ tool: 'todo_list', args: {} }]; await lab.say(await lab.chat(), 'SCRIPT:n') // a new one works with the new file
  expect((await lab.api.get('/api/security/audit?decision=incident')).items.map((i: any) => i.reason).join()).toContain('records were replaced')
})
test('the backend dies without warning: within 20 seconds the guard itself stops groups and workforce chats', async () => {
  const c = await lab.chat(), monitor = lab.app.server.monitor as any
  monitor.timers.forEach(clearInterval); monitor.check = async () => monitor.state // as if the process were gone: nobody renews the lease
  const at = Date.now(); await until(() => (lab.sql('SELECT expires FROM lease')[0]?.expires ?? 0) * 1000 < Date.now(), 25_000); times.leaseEnds = Date.now() - at; expect(times.leaseEnds).toBeLessThanOrEqual(20_500)
  const before = lab.model.seen.length
  await lab.direct('prompt.submit', { profile: 'default', session_id: c, text: 'AROUND', input_id: id() }); await lab.direct('groups.send', { room_id: group, event_id: id(), payload: { thread_id: 'main', text: 'AROUND' } })
  await until(() => lab.sql("SELECT count(*) AS n FROM audit WHERE decision = 'block' AND reason LIKE '%not confirming%'")[0].n >= 2, 8_000)
  expect(lab.model.turns(s => lab.model.seen.indexOf(s) >= before && /AROUND/.test(s.all))).toEqual([])
})
