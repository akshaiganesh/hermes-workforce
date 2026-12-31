/** Can a second check stop what the first one missed, and is what runs exactly what was approved? */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { ProbeLab } from '../support/probe-lab.ts'
import { until } from '../support/until.ts'

let lab: ProbeLab
beforeAll(async () => { lab = await new ProbeLab({ default: { settings: 'approvals: {mode: manual, timeout: 6}\n' } }).start() })
afterAll(() => lab?.stop())
afterEach(() => lab.probe({}))
const ran = (name: string) => existsSync(join(lab.hermes.home, name))
const touch = (name: string, extra = '') => ({ tool: 'terminal', args: { command: `touch ~/${name}${extra && ` # ${extra}`}` } })
const last = (what: string) => lab.seen(what).at(-1)

test('the gap is real: when Hermes fails while asking the plugins, a forbidden tool runs', async () => {
  expect((await lab.run('normal', [touch('normal', 'FORBIDDEN')]))[0]).toContain('refused by the first check'); expect(ran('normal')).toBe(false)
  lab.probe({ hermes_fails: true, tickets_off: true })
  await lab.run('gap', [touch('gap', 'FORBIDDEN')]); expect(ran('gap')).toBe(true)
})
test('a ticket closes it: no first check, no ticket, no run', async () => {
  lab.probe({ hermes_fails: true })
  expect((await lab.run('closed', [touch('closed', 'FORBIDDEN'), touch('closed2')])).join()).toMatch(/no ticket.*no ticket/s)
  expect(ran('closed')).toBe(false); expect(ran('closed2')).toBe(false)
  lab.probe({}); await lab.run('open', [touch('open')]); expect(ran('open')).toBe(true)
})
test('if the second check itself fails, the tool does not run', async () => {
  lab.probe({ second_fails: true }); await lab.run('broken', [touch('broken')]); expect(ran('broken')).toBe(false)
})
test('order: a normal plugin step comes before the first check, the ticket step after it', async () => {
  const from = lab.seen().length; await lab.run('order', [touch('order')])
  expect(lab.seen().slice(from).filter(e => e.tool === 'terminal').map(e => e.what)).toEqual(['outer', 'first', 'second'])
})
test('approved arguments are the ones that run', async () => {
  lab.model.scripts.same = [touch('same', 'NEEDS-OK')]; const done = await lab.send(await lab.chat(), 'SCRIPT:same'), d = await lab.decision()
  expect(ran('same')).toBe(false); await lab.api.post(`/api/decisions/${d.id}`, { choice: 'once' }); await done()
  expect(ran('same')).toBe(true); expect(last('second').digest).toBe(last('first').digest)
})
test('a call rewritten by another plugin after the first check is refused', async () => {
  expect((await lab.run('changed', [touch('CHANGE-ME')]))[0]).toContain('no ticket'); expect(ran('CHANGED')).toBe(false); expect(ran('CHANGE-ME')).toBe(false)
})
test('harmless conversion of argument types does not break the match', async () => {
  const [text] = await lab.run('types', [{ tool: 'read_file', args: { path: '~/.hermes/SOUL.md', limit: '5' } }]); expect(text).toContain('IDENTITY-default')
})
test('the plugin learns how each approval ended: approved, denied, expired, withdrawn', async () => {
  const ends: string[] = []
  for (const [name, act] of Object.entries({
    once: (d: any) => lab.api.post(`/api/decisions/${d.id}`, { choice: 'once' }), deny: (d: any) => lab.api.post(`/api/decisions/${d.id}`, { choice: 'deny' }),
    timeout: async () => {}, stop: (d: any) => lab.api.post(`/api/agents/default/conversations/${d.conversationId}/interrupt`),
  })) {
    lab.model.scripts[`end-${name}`] = [touch(`end-${name}`, 'NEEDS-OK')]; const before = lab.seen('outcome').length, done = await lab.send(await lab.chat(), `SCRIPT:end-${name}`)
    await act(await lab.decision()); await done(); await until(() => lab.seen('outcome').length > before); ends.push(last('outcome').choice)
    expect(last('outcome').call).toBe(lab.seen('first').at(-1).call); expect(ran(`end-${name}`)).toBe(name === 'once')
    await until(async () => !(await lab.api.get('/api/decisions')).decisions.length)
  }
  expect(ends).toEqual(['once', 'deny', 'timeout', 'cancelled'])
})
test('several calls at once each need and use their own ticket', async () => {
  const from = lab.seen().length, read = { tool: 'read_file', args: { path: '~/.hermes/SOUL.md' } }
  const results = await lab.run('many', [{ calls: [read, { ...read, args: { ...read.args, limit: 1 } }, { tool: 'read_file', args: { path: '~/.hermes/config.yaml', limit: 3 } }, touch('many-ok'), touch('many-no', 'FORBIDDEN')] }])
  expect(results).toHaveLength(5); expect(ran('many-ok')).toBe(true); expect(ran('many-no')).toBe(false)
  const second = lab.seen().slice(from).filter(e => e.what === 'second'); expect(second).toHaveLength(4); expect(second.every(e => e.ticket)).toBe(true); expect(new Set(second.map(e => e.call)).size).toBe(4)
})
test('several approvals in one reply: each answer releases only its own call', async () => {
  lab.model.scripts.pair = [{ calls: [touch('pair-a', 'NEEDS-OK'), touch('pair-b', 'NEEDS-OK')] }]; const done = await lab.send(await lab.chat(), 'SCRIPT:pair'), answered = new Set<string>()
  for (const choice of ['once', 'deny']) { const d: any = await until(async () => (await lab.api.get('/api/decisions')).decisions.find((x: any) => !answered.has(x.id))); answered.add(d.id); await lab.api.post(`/api/decisions/${d.id}`, { choice }) }
  await done(); expect([ran('pair-a'), ran('pair-b')].filter(Boolean)).toHaveLength(1)
})
test('tools called through another tool are checked and ticketed too', async () => {
  const from = lab.seen().length
  await lab.run('nested', [{ tool: 'execute_code', args: { code: 'from hermes_tools import terminal\nprint(terminal("touch ~/nested-ok"))\nprint(terminal("touch ~/nested-no # FORB" + "IDDEN"))' } }])
  expect(ran('nested-no')).toBe(false); expect(ran('nested-ok')).toBe(true)
  const mine = lab.seen().slice(from); expect(mine.filter(e => e.what === 'second' && e.tool === 'terminal' && e.ticket)).toHaveLength(1)
  lab.probe({ hermes_fails: true }); await lab.run('nested2', [{ tool: 'execute_code', args: { code: 'from hermes_tools import terminal\nprint(terminal("touch ~/nested-gap"))' } }]); expect(ran('nested-gap')).toBe(false)
})
