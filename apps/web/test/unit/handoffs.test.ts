import type { Message, Task } from '@workforce/protocol'
import { expect, test } from 'vitest'
import { between, isTold, lastGiven, misses, rowsOf } from '../../src/parts/handoffs.ts'

const task = (id: string, assigneeId: string, more: Partial<Task> = {}): Task => ({ id, title: `Title ${id}`, body: '', status: 'done', state: 'done', needsYou: false, blockReason: null, assigneeId, createdBy: 'default', conversationId: 'chat', priority: 0, summary: null, createdAt: 5000, startedAt: 7000, completedAt: 9000, ...more })
const said = (id: string, role: Message['role'], at: number, text = id): Message => ({ id, role, text, at })
const show = (agentId: string, messages: Message[], tasks: Task[], more: { id?: string; newest?: boolean; whole?: boolean } = {}) =>
  rowsOf({ agentId, id: 'chat', messages, tasks, newest: true, whole: true, ...more }).map(r => isTold(r) ? `${r.way} ${r.peers.join('+')}` : r.id)
const talk = [said('ask', 'user', 5300), said('make', 'tool', 5600), said('answer', 'agent', 5900)]

test('the line stands where the work was given: after the question, before the answer, even within one second', () => {
  expect(show('default', talk, [task('a', 'scout')])).toEqual(['ask', 'to scout', 'answer'])
})

test('work given in one go is one line, and everyone is named once', () => {
  expect(show('default', talk, [task('a', 'scout'), task('b', 'writer'), task('c', 'scout')])).toEqual(['ask', 'to scout+writer', 'answer'])
})

test('those told in the same second stand in the order they began', () => {
  expect(show('default', talk, [task('a', 'writer', { startedAt: null, state: 'waiting' }), task('b', 'qualifier', { startedAt: 8000 }), task('c', 'scout')])).toEqual(['ask', 'to scout+qualifier+writer', 'answer'])
})

test('nobody was told of a plan that waits, was refused or belongs to another chat', () => {
  for (const more of [{ state: 'approval' }, { state: 'held' }, { state: 'archived', startedAt: null }, { conversationId: 'other' }, { conversationId: null }, { createdBy: null }] as Partial<Task>[]) expect(show('default', talk, [task('a', 'scout', more)]), JSON.stringify(more)).toEqual(['ask', 'answer'])
  expect(show('default', talk, [task('a', 'scout', { state: 'archived' })])).toEqual(['ask', 'to scout', 'answer'])
})

test('the note of Hermes that a task is done becomes a message from who did it; any other note stays as it is', () => {
  const notes = [said('n1', 'notice', 9000, 'Task "Title a" completed'), said('n2', 'notice', 9500, 'Task "Title b" completed'), said('n3', 'notice', 9600, 'Task "Title a" crashed')]
  expect(show('default', [...talk, ...notes], [task('a', 'scout'), task('b', 'writer')])).toEqual(['ask', 'to scout+writer', 'answer', 'from scout+writer', 'n3'])
  expect(show('default', notes, [])).toEqual(['n1', 'n2', 'n3'])
  expect(misses(notes, [task('a', 'scout')])).toBe(true); expect(misses(notes, [task('a', 'scout'), task('b', 'writer')])).toBe(false)
})

test('the other agent sees it arrive in its newest chat, when it started, and not in its older ones', () => {
  const own = [said('hi', 'user', 6000), said('hello', 'agent', 6500), said('later', 'user', 8000)]
  expect(show('scout', own, [task('a', 'scout')], { id: 'own' })).toEqual(['hi', 'hello', 'from default', 'later'])
  expect(show('scout', own, [task('a', 'scout')], { id: 'own', newest: false })).toEqual(['hi', 'hello', 'later'])
  expect(show('scout', own, [task('a', 'scout', { startedAt: null, state: 'waiting' })], { id: 'own' })).toEqual(['hi', 'hello', 'later'])
  expect(show('scout', [], [task('a', 'scout')], { id: '' })).toEqual(['from default'])
})

test('what is older than the loaded messages waits until those are loaded', () => {
  const own = [said('late', 'user', 20_000)]
  expect(show('scout', own, [task('a', 'scout')], { whole: false })).toEqual(['late'])
  expect(show('scout', own, [task('a', 'scout')])).toEqual(['from default', 'late'])
})

test('an exchange holds what two agents told each other, oldest first, and the last request is the newest that started', () => {
  const tasks = [task('b', 'scout', { createdAt: 9000, startedAt: 9500 }), task('a', 'scout'), task('c', 'writer'), task('d', 'scout', { startedAt: null, state: 'ready' })]
  expect(between(tasks, 'scout', 'default').map(t => t.id)).toEqual(['a', 'd', 'b']); expect(lastGiven(tasks, 'scout')?.id).toBe('b'); expect(lastGiven(tasks, 'qualifier')).toBeUndefined()
})
