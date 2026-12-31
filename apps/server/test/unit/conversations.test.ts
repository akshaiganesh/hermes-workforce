import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ActivityLog } from '../../src/activity.ts'
import { Agents } from '../../src/agents.ts'
import { Conversations } from '../../src/conversations.ts'
import { openDatabase, type Db } from '../../src/db.ts'
import { Decisions } from '../../src/decisions.ts'
import { Live } from '../../src/live.ts'
import { NO_REPLY } from '../../src/translate.ts'
import { NO_GUARD } from '../support/app.ts'
import { FakeHermes } from '../support/guarded-home.ts'
import { until } from '../support/until.ts'

let hermes: FakeHermes, db: Db, chats: Conversations, live: Live
const snapshot = { prompts: [], pending: [], replay_epoch: 'e', last_sequence: 0, running: false, revision: 1, execution_generation: 0, subscription_id: 's' }
beforeEach(() => {
  hermes = new FakeHermes('/nowhere'); db = openDatabase(':memory:')
  hermes.replies['profiles.list'] = () => ({ profiles: [{ name: 'default' }] }); hermes.replies['session.resume'] = () => snapshot; hermes.replies['session.list'] = () => ({ sessions: [] })
  const activity = new ActivityLog(db); chats = new Conversations(hermes as any, new Agents(hermes as any), new Decisions(activity, db), activity, NO_GUARD)
  live = new Live(chats, () => true)
})
afterEach(() => { live.close(); chats.stop(); db.close() })

const refusal = (data: object) => Object.assign(new Error('Permission denied'), { name: 'JsonRpcGatewayError', data })
const message = { requestId: 'request-1', text: 'hi', images: [] }

test('a message sent right after Hermes reconnected opens the chat again and is sent once', async () => {
  await chats.state('default', 'c1'); let refused = 0
  hermes.replies['prompt.submit'] = () => { if (!refused++) throw refusal({ reason: 'permission_denied', field: 'subscription', detail: 'resume required' }); return {} }
  await chats.send('default', 'c1', message)
  expect(hermes.called('prompt.submit').map(c => c.params.input_id)).toEqual(['request-1', 'request-1']); expect(hermes.called('session.resume')).toHaveLength(2)
})
test('any other refusal is not tried again', async () => {
  hermes.replies['prompt.submit'] = () => { throw refusal({ reason: 'permission_denied', field: 'profile', detail: 'not yours' }) }
  await expect(chats.send('default', 'c1', message)).rejects.toThrow('Permission denied'); expect(hermes.called('prompt.submit')).toHaveLength(1)
})

class Browser extends EventEmitter {
  readonly OPEN = 1; readyState = 1; bufferedAmount = 0; sent: any[] = []
  send(text: string) { this.sent.push(JSON.parse(text)) }
  close() {} terminate() {} ping() {}
  say(type: string, conversationId = 'c1') { this.emit('message', JSON.stringify({ type, agentId: 'default', conversationId })) }
}
const slow = () => { let open = () => {}; hermes.replies['session.resume'] = () => new Promise(r => { open = () => r(snapshot) }); return () => open() }

test('leaving a chat while it is still opening stops following it', async () => {
  const open = slow(), b = new Browser(); live.add(b as any, 'd', { type: 'status', hermes: 'connected' })
  b.say('watch'); await until(() => hermes.called('session.resume').length); b.say('unwatch'); open(); await new Promise(r => setTimeout(r, 50))
  expect(chats.viewers.size).toBe(0); expect(b.sent.filter(e => e.type === 'conversation.state')).toEqual([])
})
test('leaving and coming back while it is still opening keeps following it', async () => {
  const open = slow(), b = new Browser(); live.add(b as any, 'd', { type: 'status', hermes: 'connected' })
  b.say('watch'); await until(() => hermes.called('session.resume').length); b.say('unwatch'); b.say('watch'); open(); await until(() => b.sent.some(e => e.type === 'conversation.state'))
  expect(chats.viewers.get('c1')).toBe(1); b.say('unwatch'); expect(chats.viewers.size).toBe(0)
})
test('opening many chats at once cannot pass the limit', async () => {
  const b = new Browser(); live.add(b as any, 'd', { type: 'status', hermes: 'connected' }); for (let n = 0; n < 30; n++) b.say('watch', `c${n}`)
  await until(() => b.sent.filter(e => e.type === 'error').length === 10); await until(() => chats.viewers.size === 20)
})

test('the timeline has no empty lines: not for tools without a summary, not for notices nobody typed or answered', async () => {
  await chats.state('default', 'c1'); let seq = 0; const event = (type: string, payload: object) => hermes.emit('event', { type, session_id: 'c1', replay_epoch: 'e', seq: ++seq, payload })
  event('message.start', { user_text: '' }); event('message.delta', { text: NO_REPLY }); event('message.complete', { text: NO_REPLY, outcome: 'completed' })
  event('message.start', { user_text: 'Plan it' }); event('tool.start', { tool_id: 't', name: 'kanban_create' }); event('tool.start', { tool_id: 'u', name: 'terminal', context: 'ls' }); event('message.complete', { text: 'Done', outcome: 'completed' })
  expect(db.prepare('SELECT text FROM activity ORDER BY rowid').pluck().all()).toEqual(['Started on: Plan it', 'Used kanban_create', 'Used terminal: ls', 'Finished: Done'])
})
test('the main agent is called Main Hermes unless the user named it', async () => {
  hermes.replies['profiles.list'] = () => ({ profiles: [{ name: 'default', is_default: true }, { name: 'scout' }] }); expect((await new Agents(hermes as any).list()).map(a => a.name)).toEqual(['Main Hermes', 'scout'])
  hermes.replies['profiles.list'] = () => ({ profiles: [{ name: 'default', display_name: 'Ada', is_default: true }] }); expect((await new Agents(hermes as any).list()).map(a => a.name)).toEqual(['Ada'])
})
test('a message waiting its turn appears at once for everyone watching, and only when the queue changed', async () => {
  const b = new Browser(); live.add(b as any, 'd', { type: 'status', hermes: 'connected' }); b.say('watch'); await until(() => b.sent.some(e => e.type === 'conversation.state'))
  const info = (seq: number, pending: object[]) => hermes.emit('event', { type: 'session.info', session_id: 'c1', replay_epoch: 'e', seq, payload: { pending } }), next = { input_id: 'r2', text: 'Next', status: 'queued' }
  info(1, []); info(2, [next]); info(3, [next]); info(4, [])
  await until(() => b.sent.filter(e => e.type === 'conversation.event').length >= 2); expect(b.sent.filter(e => e.type === 'conversation.event').map(e => e.event)).toEqual([{ kind: 'queue', queued: [{ requestId: 'r2', text: 'Next' }], lost: [] }, { kind: 'queue', queued: [], lost: [] }])
})
test('a message lost with a stopped Hermes is shown, and nothing more is sent into that chat', async () => {
  const rows = [{ admission_id: 'a1', input_id: 'r1', text: 'Long work', status: 'unknown', execution_generation: 4 }, { admission_id: 'a0', input_id: 'r0', text: 'internal', display_kind: 'hidden', status: 'unknown', execution_generation: 3 }, { admission_id: 'a2', input_id: 'r2', text: 'Next', status: 'queued', execution_generation: null }]
  hermes.replies['session.resume'] = () => ({ ...snapshot, pending: rows }); expect(await chats.state('default', 'c1')).toMatchObject({ running: false, lost: [{ requestId: 'r1', text: 'Long work' }, { requestId: 'r0', text: '' }], queued: [{ requestId: 'r2' }] })
  await expect(chats.send('default', 'c1', message)).rejects.toMatchObject({ code: 'chat_cut_off' }); expect(hermes.called('prompt.submit')).toEqual([])
})
