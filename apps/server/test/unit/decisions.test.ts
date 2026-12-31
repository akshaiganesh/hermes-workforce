import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ActivityLog } from '../../src/activity.ts'
import { UNKNOWN } from '../../src/consequences.ts'
import { openDatabase, type Db } from '../../src/db.ts'
import { Decisions, type Asked, type GuardNotes } from '../../src/decisions.ts'

let db: Db, activity: ActivityLog, decisions: Decisions, sent: any[], notes: Partial<GuardNotes>
const phone = { id: 'd1', name: 'Phone' }, laptop = { id: 'd2', name: 'Laptop' }
beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); db = openDatabase(':memory:'); activity = new ActivityLog(db); sent = []; notes = {}; decisions = make() })
afterEach(() => { vi.useRealTimers(); db.close() })
const make = () => new Decisions(activity, db, { asked: ref => notes.asked?.(ref), outcome: (c, command, since) => notes.outcome?.(c, command, since) })
const asked = (more: Partial<Asked> = {}): Asked => ({ id: 'a1', kind: 'approval', agentId: 'default', conversationId: 'c1', groupId: null, taskId: null, action: 'rm -rf /tmp/x', reason: 'delete', why: '', details: {}, choices: ['once', 'deny'], multiSelect: false, createdAt: 1_000_000, expiresAt: 1_300_000, ...more })
const add = (more: Partial<Asked> = {}, respond: () => Promise<boolean> = async () => true) => { decisions.add(asked(more), a => { sent.push(a); return respond() }); return decisions.list().find(d => d.id === (more.id ?? 'a1'))! }
const past = () => decisions.history({ limit: 10 }).decisions

test('shows the exact action, what it can do, and keeps the answer with the device', async () => {
  const d = add(); expect(d).toMatchObject({ state: 'pending', action: 'rm -rf /tmp/x', tool: 'terminal', consequence: expect.stringContaining('Runs a command'), hidden: false })
  await decisions.answer('a1', { digest: d.digest, choice: 'once' }, phone)
  expect(sent).toHaveLength(1); expect(decisions.list()).toEqual([]); expect(past()).toMatchObject([{ id: 'a1', state: 'approved', answer: 'once', answeredBy: 'Phone', endedAt: 1_000_000 }])
})
test('an answer to anything else than what is shown now is refused', async () => {
  const before = add(); add({ action: 'rm -rf /home' }); await expect(decisions.answer('a1', { digest: before.digest, choice: 'once' }, phone)).rejects.toMatchObject({ code: 'decision_changed', status: 409 })
  await expect(decisions.answer('a1', { digest: '', choice: 'once' }, phone)).rejects.toMatchObject({ code: 'decision_changed' }); expect(sent).toEqual([])
})
test.each([['the command', { action: 'other' }], ['the agent', { agentId: 'scout' }], ['the place', { conversationId: 'c2' }], ['the details', { details: { runs_on: 'server' } }], ['the reason', { reason: 'other' }]])('the fingerprint covers %s', (_, change) => {
  const one = add().digest; expect(add({ id: 'a2' }).digest).not.toBe(one); expect(add(change).digest).not.toBe(one)
})
test('a second device is told what the first one answered', async () => {
  const d = add(); await decisions.answer('a1', { digest: d.digest, choice: 'deny' }, phone)
  await expect(decisions.answer('a1', { digest: d.digest, choice: 'once' }, laptop)).rejects.toMatchObject({ code: 'decision_closed', status: 410, message: expect.stringMatching(/refused.*Phone/) }); expect(sent).toHaveLength(1)
})
test('two answers at the same moment: only one is passed on', async () => {
  const d = add(), results = await Promise.allSettled([phone, laptop].map(x => decisions.answer('a1', { digest: d.digest, choice: 'once' }, x))); expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']); expect(sent).toHaveLength(1)
})
test('an answer that cannot be recorded is not passed on', async () => {
  const d = add(); db.exec("CREATE TRIGGER full BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT, 'disk full'); END"); await expect(decisions.answer('a1', { digest: d.digest, choice: 'once' }, phone)).rejects.toThrow('disk full'); expect(sent).toEqual([])
})
test('Hermes not reachable: the request stays open and can be answered again', async () => {
  let down = true; const d = add({}, async () => { if (down) throw new Error('offline'); return true }); await expect(decisions.answer('a1', { digest: d.digest, choice: 'once' }, phone)).rejects.toThrow('offline'); expect(decisions.list()).toHaveLength(1)
  down = false; await decisions.answer('a1', { digest: d.digest, choice: 'once' }, phone); expect(past()).toMatchObject([{ state: 'approved' }])
})
test('one that ran out is expired, and too late to answer', async () => {
  const d = add(); vi.setSystemTime(1_400_000); await expect(decisions.answer('a1', { digest: d.digest, choice: 'once' }, phone)).rejects.toMatchObject({ code: 'decision_closed' }); expect(sent).toEqual([]); expect(past()).toMatchObject([{ state: 'expired' }])
})
test('one that vanishes says how only when the guard knows, also a moment later', () => {
  add(); decisions.settle('a1'); expect(past()[0]!.state).toBe('closed'); notes.outcome = () => 'deny'; vi.advanceTimersByTime(2000); expect(past()[0]!.state).toBe('denied')
  notes.outcome = undefined; add({ id: 'a2' }); decisions.settle('a2'); vi.advanceTimersByTime(2000); expect(past()[0]).toMatchObject({ id: 'a2', state: 'closed', answer: null })
})
test("a question from the guard shows the tool's full input, without the guard's own marks", () => {
  notes.asked = ref => ref === '0123456789ab' ? { tool: 'memory', args: { content: 'the whole text' }, reason: 'Save to your personal memory.', choice: null, ok: null } : undefined
  expect(add({ action: '[workforce-guard] Save to your personal memory. (ref 0123456789ab)', reason: '[workforce-guard] Save to your personal memory. (ref 0123456789ab)' })).toMatchObject({ tool: 'memory', args: { content: 'the whole text' }, action: 'Save to your personal memory.', consequence: expect.stringContaining('Telegram') })
})
test('an approved action that went wrong is marked as failed', async () => {
  const d = add(); await decisions.answer('a1', { digest: d.digest, choice: 'once' }, phone); decisions.ran('c1', 'something else', false); expect(past()[0]!.state).toBe('approved'); decisions.ran('c1', 'rm -rf /tmp/x', false); expect(past()[0]!.state).toBe('failed')
})
test('unknown actions say so, and text Hermes hid is pointed out', () => {
  expect(add({ details: { approval_kind: 'brand_new_tool' } }).consequence).toBe(UNKNOWN); expect(add({ id: 'a2', action: 'curl -H "Authorization: ***"' }).hidden).toBe(true)
})
test('after a restart, what is still open stays open and the rest is closed', () => {
  add(); add({ id: 'a2' }); const later = decisions = make(); later.add(asked({ id: 'a2' }), async () => true); later.reconcile(); vi.advanceTimersByTime(2000)
  expect(later.list().map(d => d.id)).toEqual(['a2']); expect(past()).toMatchObject([{ id: 'a1', state: 'closed' }])
})
test('hearing about the same request again announces nothing', () => { let n = 0; decisions.on('needed', () => n++); add(); add(); add(); expect(n).toBe(1) })
test('a question needs text, and is kept as answered', async () => {
  const d = add({ kind: 'question', choices: ['London'] }); await expect(decisions.answer('a1', { digest: d.digest, answer: '  ' }, phone)).rejects.toMatchObject({ code: 'invalid_choice' }); await decisions.answer('a1', { digest: d.digest, answer: 'Paris' }, phone); expect(past()).toMatchObject([{ state: 'answered', answer: 'Paris' }])
})
test('history is paged, and details are deleted after 90 days', async () => {
  for (const id of ['a1', 'a2', 'a3']) { const d = add({ id }); await decisions.answer(id, { digest: d.digest, choice: 'deny' }, phone) }
  const first = decisions.history({ limit: 2 }); expect(first.decisions.map(d => d.id)).toEqual(['a3', 'a2']); expect(decisions.history({ limit: 2, before: first.before! })).toMatchObject({ decisions: [{ id: 'a1' }], before: null })
  decisions.prune(1_000_000 + 91 * 86_400_000); expect(past()).toEqual([])
})
test('a guard question that was approved and failed, or ended while this app was off, is found by its mark', async () => {
  const mark = '[workforce-guard] Save. (ref 0123456789ab)', note = { tool: 'memory', args: {}, reason: 'Save.', choice: null as string | null, ok: null as boolean | null }; notes.asked = () => note
  const d = add({ action: mark, reason: mark }); await decisions.answer('a1', { digest: d.digest, choice: 'once' }, phone); note.ok = false; decisions.ran('c1', null, false); expect(past()[0]!.state).toBe('failed')
  add({ id: 'a2', action: mark, reason: mark }); note.choice = 'deny'; decisions = make(); decisions.reconcile(); expect(past()[0]).toMatchObject({ id: 'a2', state: 'denied' })
})
test('hearing about a request while its answer is on the way does not open it again', async () => {
  let done = (_: boolean) => {}; const d = add({}, () => new Promise(r => { done = r })), answer = decisions.answer('a1', { digest: d.digest, choice: 'once' }, phone); add(); done(true); await answer
  expect(decisions.list()).toEqual([]); expect(past()).toMatchObject([{ state: 'approved' }])
})
