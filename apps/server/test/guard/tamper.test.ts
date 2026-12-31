/** The guard is changed, switched off or restored while everything runs: how fast the backend notices, and that work stops in both places. */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { id } from '../support/app.ts'
import { Lab } from '../support/guarded-lab.ts'
import { until } from '../support/until.ts'

let lab: Lab, group: string, chat: string
const times: Record<string, number> = {}
beforeAll(async () => { lab = await new Lab().start(); await lab.healthy(); group = await lab.group(); chat = await lab.chat() })
afterAll(async () => { console.log('NOTICED AFTER MS', JSON.stringify(times)); await lab?.stop() })

/** Every way to start work through the app is refused; everyday use and talking to a specialist are not. */
async function refused() {
  const no = { status: 503, code: 'guard_unhealthy' }
  await expect(lab.group(), 'new group').rejects.toMatchObject(no)
  await expect(lab.api.post(`/api/groups/${group}/messages`, { requestId: id(), text: 'go' }), 'group message').rejects.toMatchObject(no)
  await expect(lab.api.post(`/api/agents/default/conversations/${chat}/messages`, { requestId: id(), text: 'go' }), 'workforce chat').rejects.toMatchObject(no)
  await expect(lab.chat(), 'new workforce chat').rejects.toMatchObject(no)
  await expect(lab.api.post('/api/tasks', { requestId: id(), title: 'x', assigneeId: 'scout' }), 'task').rejects.toMatchObject(no)
}
/** Around the app, straight to Hermes: the guard itself must stop the group before the model. */
async function groupStopsInHermes() {
  const before = lab.model.seen.length
  await lab.direct('groups.send', { room_id: group, event_id: id(), payload: { thread_id: 'main', text: 'AROUND the app' } }).catch(e => { throw new Error('direct send failed: ' + e.message) })
  await until(async () => { const s = await lab.api.get(`/api/groups/${group}`); return s.latestSeq > 1 && !s.working }, 20_000)
  // Hermes's own title maker still sends the message to the model. The agents do not.
  expect(lab.model.turns(s => lab.model.seen.indexOf(s) >= before && /AROUND the app/.test(s.all))).toEqual([])
}
const rules = (agent: string) => join(lab.guard(agent), 'rules.py')

test('a changed file: noticed, the running specialist is stopped, and nothing new starts', async () => {
  let release = () => {}; const slow = new Promise<void>(r => { release = r })
  lab.model.scripts.slow = [async () => { await slow; return { tool: 'web_search', args: { query: 'x' } } }]
  lab.model.scripts.go = [{ tool: 'kanban_create', args: { title: 'Slow', assignee: 'scout', body: 'SCRIPT:slow' } }, { text: 'ok' }]
  await lab.say(chat, 'SCRIPT:go'); await lab.approve(chat); const t = (await lab.api.get('/api/tasks')).tasks.find((x: any) => x.title === 'Slow'); await until(() => lab.model.seen.some(s => s.script === 'slow'), 30_000)
  const original = readFileSync(rules('scout')), at = Date.now(); appendFileSync(rules('scout'), '\n')
  times.fileChanged = await lab.noticed('guard_changed'); await lab.reaches(t.id, 'blocked', 15_000); times.specialistStopped = Date.now() - at; release()
  expect(times.fileChanged).toBeLessThan(3000); expect(lab.sql('SELECT * FROM lease')).toEqual([])
  await refused(); await groupStopsInHermes()
  expect(await lab.terminal('hello')).toContain('ok'); await lab.say(await lab.chat('scout'), 'hello', 'scout')
  writeFileSync(rules('scout'), original); times.restoredIsNoticed = await lab.noticed('restart_needed'); await refused()
})
test('after a restart with the right files work is possible again, but stopped tasks stay stopped', async () => {
  const at = Date.now(); await lab.restartHermes(); await lab.healthy(30_000); times.healthyAfterRestart = Date.now() - at
  const t = (await lab.api.get('/api/tasks')).tasks.find((x: any) => x.title === 'Slow'); expect(t.status).toBe('blocked')
  await lab.api.post(`/api/groups/${group}/messages`, { requestId: id(), text: 'hello again' })
})
test('switched off in the settings and restarted: the backend refuses everything, and Scout has no web access', async () => {
  const config = join(lab.hermes.hermesHome, 'config.yaml'), text = readFileSync(config, 'utf8')
  writeFileSync(config, text.replace('enabled: [workforce-guard, testweb]', 'enabled: [testweb]')); await lab.restartHermes(); await lab.noticed('guard_not_answering', 25_000); await refused()
  // Scout too, with a task made in a terminal: its worker runs without the guard. The web comes from the guard, so there is none. True only while no other web provider has a key (here, as on the real laptop, none has).
  const scout = join(lab.hermes.hermesHome, 'profiles/scout/config.yaml'), own = readFileSync(scout, 'utf8'); writeFileSync(scout, own.replace('enabled: [workforce-guard, testweb]', 'enabled: []')); const before = lab.model.seen.length
  await lab.hermes.cli('kanban', 'create', 'UNGUARDED', '--assignee', 'scout', '--body', 'x'); const turn = await until(() => lab.model.seen.slice(before).find(s => s.board), 25_000)
  expect(turn.tools.filter(t => /web|terminal|execute|delegate|browser/.test(t))).toEqual([])
  writeFileSync(config, text); writeFileSync(scout, own)
})
test('a guard that cannot load: the same', async () => {
  const init = join(lab.guard('default'), '__init__.py'), text = readFileSync(init, 'utf8')
  writeFileSync(init, 'this is not python('); await lab.restartHermes(); await lab.noticed('guard_not_answering', 25_000)
  expect((await lab.security()).problems.map((p: any) => p.code)).toContain('guard_changed'); await refused(); writeFileSync(init, text); expect(existsSync(init)).toBe(true)
})
