import { afterEach, beforeEach, expect, test } from 'vitest'
import { Crew } from '../support/crew.ts'

let crew: Crew, log: any[], status: any, room: any, context: any
beforeEach(async () => {
  crew = new Crew(); await crew.monitor.check(); log = []; status = { working: false, max_rounds: 3, max_continues: 5, pending_actions: [], member_activity: [] }; context = { purpose: 'Find leads', notes: '', routing: 'lead', lead_member_id: 'default' }
  room = { room_id: 'g', name: 'Team', members: [{ member_id: 'default', profile: 'default' }, { member_id: 'scout', profile: 'scout' }], created_at: 1, updated_at: 2, latest_seq: 0, revision: 4 }
  crew.hermes.replies['groups.state'] = () => ({ room: { ...room, latest_seq: log.length }, driver_status: status, context }); crew.hermes.replies['groups.create'] = () => ({ room })
  for (const change of ['groups.rename', 'groups.context']) crew.hermes.replies[change] = () => ({ room: { ...room, revision: ++room.revision } }) // as Hermes does
  crew.hermes.replies['groups.log'] = ({ since_seq, limit }) => { const events = log.slice(since_seq, since_seq + limit); return { events, has_more: since_seq + limit < log.length } }
})
afterEach(() => crew.stop())
const event = (kind: string, payload: object = {}, actor: object = {}) => { log.push({ seq: log.length + 1, event_id: `e${log.length + 1}`, kind, payload, actor, created_at: 10 + log.length }) }
const said = (thread: string, text: string, who?: string) => event(who ? 'message.member' : 'message.user', { thread_id: thread, text }, who ? { profile: who } : {})

test('a new group is led by Main Hermes and keeps its purpose; without Main everyone answers', async () => {
  expect(await crew.groups.create({ requestId: 'request-1', name: 'Team', purpose: 'Find leads', agentIds: ['default', 'scout'] })).toMatchObject({ leadAgentId: 'default', purpose: 'Find leads' })
  expect(crew.hermes.called('groups.context').at(-1)!.params).toMatchObject({ room_id: 'wf-request-1', purpose: 'Find leads', routing: 'lead', lead_member_id: 'default' })
  await crew.groups.create({ requestId: 'request-2', name: 'Two', purpose: '', agentIds: ['scout', 'writer'] }); expect(crew.hermes.called('groups.context').at(-1)!.params).toMatchObject({ routing: 'everyone' })
})
test('a message without a topic opens one; the same request opens it once', async () => {
  const { topicId } = await crew.groups.send('g', { requestId: 'request-1', text: 'Which clinics?' }); expect((await crew.groups.send('g', { requestId: 'request-1', text: 'Which clinics?' })).topicId).toBe(topicId)
  await crew.groups.send('g', { requestId: 'request-2', text: 'And why?', topicId }); expect(crew.hermes.called('groups.send').map(c => c.params.payload.thread_id)).toEqual([topicId, topicId, topicId])
  expect((await crew.groups.state('g')).topics).toMatchObject([{ id: topicId, title: 'Which clinics?' }]); await expect(crew.groups.send('g', { requestId: 'request-3', text: 'x', topicId: 'made-up' })).rejects.toMatchObject({ code: 'topic_not_found' })
})
test("one topic's messages are read past those of others", async () => {
  said('a', 'A1'); for (let n = 0; n < 250; n++) said('b', `B${n}`); said('a', 'A2', 'scout'); const { messages, older } = await crew.groups.messages('g', { limit: 10, topicId: 'a' }); expect(messages.map(m => [m.text, m.topicId, m.agentId])).toEqual([['A1', 'a', null], ['A2', 'a', 'scout']]); expect(older).toBeNull()
  const page = await crew.groups.messages('g', { limit: 3, topicId: 'b' }); expect(page.messages.map(m => m.text)).toEqual(['B247', 'B248', 'B249']); expect((await crew.groups.messages('g', { limit: 2, topicId: 'b', before: page.older! })).messages.map(m => m.text)).toEqual(['B245', 'B246'])
})
test('a discussion at its limit is paused, can be continued a few times, and a new message ends the pause', async () => {
  said('a', 'Debate'); event('room.activity', { status: 'bounded', thread_id: 'a', discussion_event_id: 'e1' }); expect((await crew.groups.state('g')).paused).toEqual({ topicId: 'a', continuesLeft: 5 })
  await crew.groups.continue('g'); expect(crew.hermes.called('groups.continue')[0]!.params).toEqual({ room_id: 'g', discussion_event_id: 'e1' }); event('room.continued', { discussion_event_id: 'e1', thread_id: 'a' }); expect((await crew.groups.state('g')).paused).toBeNull(); await expect(crew.groups.continue('g')).rejects.toMatchObject({ code: 'not_paused', status: 409 })
  event('room.activity', { status: 'bounded', thread_id: 'a', discussion_event_id: 'e1' }); expect((await crew.groups.state('g')).paused).toEqual({ topicId: 'a', continuesLeft: 4 }); said('a', 'enough'); expect((await crew.groups.state('g')).paused).toBeNull()
})
test('a reply cut off by a crash is shown and can be dropped', async () => {
  status.pending_actions = [{ kind: 'discard', member_id: 'scout', task_id: 't', execution_generation: 2 }]; expect((await crew.groups.state('g')).stuck).toEqual(['scout']); await crew.groups.drop('g'); expect(crew.hermes.called('groups.discard')[0]!.params).toEqual({ room_id: 'g', member_id: 'scout', task_id: 't', execution_generation: 2 })
})
test('name, purpose and members can change; the lead follows the members', async () => {
  await crew.groups.update('g', 'request-1', { name: 'New', purpose: 'Other', agentIds: ['scout', 'writer'] }); expect(crew.hermes.called('groups.rename')[0]!.params).toMatchObject({ name: 'New' })
  expect(crew.hermes.called('groups.members.update')[0]!.params).toMatchObject({ expected_revision: 6, members: [{ member_id: 'scout' }, { member_id: 'writer' }] }); expect(crew.hermes.called('groups.context').at(-1)!.params).toMatchObject({ purpose: 'Other', routing: 'everyone' })
  expect(crew.hermes.calls.findIndex(c => c.method === 'groups.context')).toBeLessThan(crew.hermes.calls.findIndex(c => c.method === 'groups.members.update')) // a lead cannot be removed while leading
  await expect(crew.groups.update('g', 'request-2', { agentIds: ['scout', 'other'] })).rejects.toMatchObject({ code: 'agent_not_guarded' })
})
test('Main Hermes is asked by name to conclude, and only when it takes part', async () => {
  said('a', 'Which?'); await crew.groups.state('g'); await crew.groups.refresh('g'); await crew.groups.conclude('g', 'request-1', 'a'); expect(crew.hermes.called('groups.send')[0]!.params).toMatchObject({ event_id: 'request-1', payload: { thread_id: 'a', text: expect.stringMatching(/^@default /) } })
  room.members = [{ member_id: 'scout', profile: 'scout' }, { member_id: 'writer', profile: 'writer' }]; await expect(crew.groups.conclude('g', 'request-2', 'a')).rejects.toMatchObject({ code: 'no_lead' })
})
test('a paused discussion with an agent the guard does not cover does not go on', async () => {
  said('a', 'x'); event('room.activity', { status: 'bounded', thread_id: 'a', discussion_event_id: 'e1' }); room.members = [{ member_id: 'scout', profile: 'scout' }, { member_id: 'other', profile: 'other' }]
  await expect(crew.groups.continue('g')).rejects.toMatchObject({ code: 'agent_not_guarded' }); expect(crew.hermes.called('groups.continue')).toEqual([])
})
test('changes and continuing need the guard; dropping, stopping and disbanding do not', async () => {
  crew.breakGuard(); said('a', 'x'); event('room.activity', { status: 'bounded', thread_id: 'a', discussion_event_id: 'e1' }); const no = { code: 'guard_unhealthy' }
  await expect(crew.groups.continue('g')).rejects.toMatchObject(no); await expect(crew.groups.conclude('g', 'request-1', 'a')).rejects.toMatchObject(no); await expect(crew.groups.update('g', 'request-1', { name: 'x' })).rejects.toMatchObject(no)
  await crew.groups.drop('g'); await crew.groups.stopWork('g'); await crew.groups.disband('g', 'request-1'); expect(crew.hermes.called('groups.disband')).toHaveLength(1)
})
