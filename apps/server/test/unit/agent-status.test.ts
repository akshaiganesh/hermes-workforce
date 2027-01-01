import { afterEach, beforeEach, expect, test } from 'vitest'
import { AgentStatus } from '../../src/agent-status.ts'
import { Crew, SNAPSHOT } from '../support/crew.ts'
import { until } from '../support/until.ts'

let crew: Crew, status: AgentStatus
beforeEach(async () => { crew = new Crew(); await crew.monitor.check(); status = new AgentStatus(crew.hermes as any, crew.agents, crew.chats, crew.groups, crew.tasks, crew.decisions, crew.activity, crew.monitor, () => crew.monitor.state) })
afterEach(() => { status.stop(); crew.stop() })
const of = async (id: string) => (await status.list()).find(a => a.id === id)!

test('idle agents are available, with what they do and when they last did something', async () => {
  crew.activity.add({ key: 'x', kind: 'turn.finished', text: 'Finished', agentId: 'scout', at: 5000 }); expect(await of('scout')).toMatchObject({ status: 'available', role: 'finds companies and facts on the web', activity: null, lastActiveAt: 5000 }); expect(await of('other')).toMatchObject({ role: null, status: 'available' })
})
test('busy says with what: a task, a chat, a group, or somewhere else', async () => {
  crew.task('t_1', { status: 'running', title: 'Find clinics' }); expect(await of('scout')).toMatchObject({ status: 'busy', activity: { text: 'Task: Find clinics', taskId: 't_1' } })
  crew.hermes.replies['session.resume'] = () => ({ ...SNAPSHOT, running: true }); crew.hermes.replies['session.events.since'] = () => ({ events: [] }); await crew.chats.state('writer', 'c9'); expect(await of('writer')).toMatchObject({ status: 'busy', activity: { conversationId: 'c9' } })
  crew.groups.active.set('g', { name: 'Team', agentIds: ['qualifier'] }); expect(await of('qualifier')).toMatchObject({ status: 'busy', activity: { text: 'Group: Team', groupId: 'g' } }); crew.chats.busyElsewhere().set('default', 'telegram'); expect(await of('default')).toMatchObject({ status: 'busy', activity: { text: 'Working in telegram' } })
})
test('waiting for you: an open request, a stuck task or a plan', async () => {
  crew.decisions.add({ id: 'a', kind: 'approval', agentId: 'writer', conversationId: 'c1', groupId: null, taskId: null, action: 'x', reason: '', why: '', details: {}, choices: ['once', 'deny'], multiSelect: false, createdAt: 1, expiresAt: null }, async () => true); expect(await of('writer')).toMatchObject({ status: 'waiting', activity: { conversationId: 'c1' } })
  crew.task('t_1', { status: 'blocked', latest_summary: 'which city?' }); expect(await of('scout')).toMatchObject({ status: 'waiting', activity: { taskId: 't_1' } }); await crew.goals.create({ requestId: 'request-1', text: 'Find' }); crew.task('t_2', { session_id: 'chat-1', assignee: 'qualifier' }); crew.tasks.changed([]); expect(await of('default')).toMatchObject({ status: 'waiting', activity: { text: 'A plan waits for your approval', conversationId: 'chat-1' } }); expect((await of('qualifier')).status).toBe('available')
})
test('the workforce is blocked: specialists can only chat, with the reason; other agents are not affected', async () => {
  crew.breakGuard(); await crew.monitor.check(); expect(await of('scout')).toMatchObject({ status: 'chat_only', statusReason: expect.stringContaining('not answering') }); expect((await of('other')).status).toBe('available')
})
test('Hermes is gone: everyone is offline, from what was known before', async () => { await status.list(); crew.hermes.connected = false; expect((await status.list()).map(a => a.status)).toEqual(Array(5).fill('offline')) })
test('changes are announced once they settle, and only real ones', async () => {
  const heard: any[] = []; status.on('changed', a => heard.push(a)); await status.list(); crew.task('t_1', { status: 'running' }); for (let n = 0; n < 5; n++) crew.tasks.changed(['t_1']); await until(() => heard.length); await new Promise(r => setTimeout(r, 400)); crew.tasks.changed(['t_1']); await new Promise(r => setTimeout(r, 400)); expect(heard).toHaveLength(1)
})
test('a device that looks at the list just before the news goes out does not keep the others from hearing it', async () => {
  const heard: any[] = []; status.on('changed', a => heard.push(a)); crew.task('t_1', { status: 'running' }); crew.tasks.changed(['t_1']); await status.list(); await until(() => heard.length, 2000); expect(heard[0].find((a: any) => a.id === 'scout')).toMatchObject({ status: 'busy' })
})
