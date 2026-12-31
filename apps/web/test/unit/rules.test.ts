import type { Task, TaskState } from '@workforce/protocol'
import { expect, test } from 'vitest'
import { plansIn } from '../../src/api/queries.ts'
import { actionsFor, columnOf, COLUMNS } from '../../src/parts/board.ts'
import { placeOf } from '../../src/parts/places.ts'

const task = (state: TaskState, over: Partial<Task> = {}) => ({ id: `t-${state}`, state, needsYou: ['approval', 'needs_you', 'failed'].includes(state), assigneeId: 'scout', conversationId: null, ...over }) as Task
const STATES: TaskState[] = ['approval', 'held', 'waiting', 'ready', 'running', 'needs_you', 'failed', 'stopped', 'done', 'archived']

test('every task is in exactly one column of the board, so the numbers add up', () => {
  for (const state of STATES.filter(s => s !== 'archived')) expect(COLUMNS.filter(c => c.id === columnOf(task(state))), state).toHaveLength(1)
})
test('a task stopped by you is at rest; one stopped for safety needs you', () => {
  expect(columnOf(task('stopped'))).toBe('stopped')
  expect(columnOf(task('stopped', { needsYou: true }))).toBe('needs_you')
})
test('a plan is counted once, however many tasks it has', () => {
  expect(plansIn([task('approval', { conversationId: 'c1' }), task('approval', { conversationId: 'c1' }), task('approval', { conversationId: 'c2' }), task('done', { conversationId: 'c3' })])).toEqual(['c1', 'c2'])
})

test('only what the backend allows in a state is offered', () => {
  const offered = (state: TaskState, over: Partial<Task> = {}) => Object.entries(actionsFor(task(state, over))).filter(([, on]) => on).map(([name]) => name).sort()
  expect(offered('running')).toEqual(['stop'])
  expect(offered('ready')).toEqual(['archive', 'edit', 'stop'])
  expect(offered('needs_you')).toEqual(['archive', 'edit', 'start'])
  expect(offered('failed')).toEqual(['archive', 'edit', 'start'])
  expect(offered('held')).toEqual(['archive', 'edit', 'start'])
  expect(offered('held', { assigneeId: null })).toEqual(['archive', 'edit']) // nobody would do it
  expect(offered('approval')).toEqual(['archive', 'edit', 'plan']) // started only as part of its plan
  expect(offered('done')).toEqual(['archive', 'followUp'])
  expect(offered('archived')).toEqual(['followUp'])
})

test('where something happened leads to the most exact page', () => {
  const none = { conversationId: null, groupId: null, taskId: null }
  expect(placeOf({ agentId: 'scout', ...none, conversationId: 'a/b' })).toEqual({ to: '/chats/scout/a%2Fb', name: 'Chat' })
  expect(placeOf({ agentId: 'scout', ...none, groupId: 'g1', taskId: 'x' })).toEqual({ to: '/groups/g1', name: 'Group' }) // in a group Hermes names an inner turn "task"
  expect(placeOf({ agentId: 'scout', ...none, taskId: 't1' })).toEqual({ to: '/tasks/t1', name: 'Task' })
  expect(placeOf({ agentId: null, ...none, conversationId: 'c' })).toBeNull()
  expect(placeOf({ agentId: 'scout', ...none })).toBeNull()
})
