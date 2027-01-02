import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { GUARD_FOLDER } from '../../src/security/files.ts'
import { NO_REPLY, toDecision, toEvent, toMessage } from '../../src/translate.ts'

const event = (type: string, payload: object = {}) => toEvent({ type, payload })

test('a turn, its text and its tools', () => {
  expect(event('message.start', { user_submission_id: 'r1', user_text: 'hi' })).toEqual({ kind: 'turn.started', requestId: 'r1', text: 'hi' })
  expect(event('message.delta', { text: 'He' })).toEqual({ kind: 'text', text: 'He' })
  expect(event('tool.start', { tool_id: 't1', name: 'terminal', context: 'ls', args: { command: 'ls' } }))
    .toEqual({ kind: 'tool.started', tool: { id: 't1', name: 'terminal', summary: 'ls', args: { command: 'ls' } } })
  expect(event('tool.complete', { tool_id: 't1', name: 'terminal', is_error: true, result: 'x'.repeat(5000) }))
    .toMatchObject({ kind: 'tool.finished', id: 't1', ok: false, result: expect.stringMatching(/^x{4000}…$/) })
})
test('how a turn ended', () => {
  expect(event('message.complete', { text: 'done', outcome: 'completed', status: 'complete' })).toEqual({ kind: 'turn.finished', outcome: 'completed', text: 'done' })
  expect(event('message.complete', { text: '', outcome: 'cancelled', status: 'interrupted' })).toMatchObject({ outcome: 'interrupted' })
  expect(event('message.complete', { text: 'bad', outcome: 'failed', status: 'error' })).toMatchObject({ outcome: 'failed' })
})
test('delegation', () => {
  expect(event('subagent.start', { subagent_id: 's', goal: 'find' })).toEqual({ kind: 'delegation.started', id: 's', goal: 'find' })
  expect(event('subagent.complete', { subagent_id: 's', status: 'completed', summary: 'found' })).toEqual({ kind: 'delegation.finished', id: 's', status: 'completed', summary: 'found' })
})
test('unknown and internal events are ignored', () => {
  expect(event('session.usage')).toBeNull(); expect(event('something.new')).toBeNull(); expect(event('thinking.delta', { text: 'reasoning...' })).toBeNull()
})
test('an approval keeps the exact command and offers only this one action, never a rule', () => {
  const command = 'rm -rf /tmp/' + 'a'.repeat(9000)
  const d = toDecision({ kind: 'approval', prompt_id: 'p', execution_generation: 2, command, description: 'delete', why: 'manual',
    choices: ['once', 'deny', 'session', 'always'], runs_on: 'local', created_at: 1, deadline_at: 301 }, { agentId: 'a', conversationId: 'c' })
  expect(d).toMatchObject({ kind: 'approval', action: command, reason: 'delete', why: 'manual', choices: ['once', 'deny'],
    createdAt: 1000, expiresAt: 301_000, details: { runs_on: 'local' }, groupId: null })
  expect(d.id).toMatch(/^[\w-]{20,}$/)
})
test('an approval without a command shows the whole action Hermes described', () => {
  const d = toDecision({ kind: 'approval', prompt_id: 'p', execution_generation: 1, description: 'Edit file', choices: ['once'], file_diff: { path: 'a' } }, { agentId: 'a', conversationId: 'c' })
  expect(d).toMatchObject({ action: 'Edit file', details: { file_diff: { path: 'a' } } })
})
test('history rows', () => {
  expect(toMessage({ role: 'user', text: 'hi', timestamp: 2, row_id: 7 }, 'x')).toEqual({ id: '7', role: 'user', text: 'hi', at: 2000 })
  expect(toMessage({ role: 'user', text: 'What is this?\n\n[Image attached at: /c/a b.png]\n[screenshot]', row_id: 8 }, 'x')).toMatchObject({ text: 'What is this?', files: ['/c/a b.png'] })
  expect(toMessage({ role: 'user', text: 'Sum up\n@file:`/c/my notes.txt`\n\n--- Attached Context ---\n\nall of it', row_id: 8 }, 'x')).toMatchObject({ text: 'Sum up', files: ['/c/my notes.txt'] })
  expect(toMessage({ role: 'user', text: 'I typed\n[screenshot]', row_id: 8 }, 'x')).toMatchObject({ text: 'I typed\n[screenshot]' })
  expect(toMessage({ role: 'tool', name: 'terminal', context: 'ls', args: { command: 'ls' }, tool_call_id: 'c1' }, 'x'))
    .toEqual({ id: 'c1', role: 'tool', text: '', at: null, tool: { id: 'c1', name: 'terminal', summary: 'ls', args: { command: 'ls' } } })
  expect(toMessage({ role: 'system', text: 'secret prompt' }, 'x')).toBeNull()
})
test("the board's own messages are notices, never the user's words", () => {
  const notice = { role: 'user', display_kind: 'internal_notification', row_id: 9, timestamp: 1, text: '[kanban] Task t_1 completed.\nTitle: Find clinics\nAssignee: @scout\nBoard: default\n\nCheck the result or decide the next step.\nResult: x' }
  expect(toMessage(notice, 'x')).toEqual({ id: '9', role: 'notice', text: 'Task "Find clinics" completed', at: 1000 })
  expect(toMessage({ ...notice, text: 'Something else happened' }, 'x')).toMatchObject({ role: 'notice', text: 'Something else happened' })
  expect(toMessage({ ...notice, text: '[Message withheld: a pre_llm_call policy hook blocked it.]' }, 'x')).toBeNull()
  expect(toMessage({ role: 'user', text: notice.text }, 'x')).toMatchObject({ role: 'user' }) // the same words typed by the user stay the user's
})
test("the guard's silent answer to a notice is not shown", () => {
  expect(readFileSync(join(GUARD_FOLDER, '__init__.py'), 'utf8')).toContain(`"${NO_REPLY}"`)
  expect(toMessage({ role: 'assistant', text: NO_REPLY }, 'x')).toBeNull(); expect(event('message.delta', { text: NO_REPLY })).toBeNull(); expect(event('message.complete', { text: NO_REPLY, outcome: 'completed' })).toMatchObject({ text: '' })
})
