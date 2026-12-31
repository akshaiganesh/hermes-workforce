import { expect, test } from 'vitest'
import { toDecision, toEvent, toMessage } from '../../src/translate.ts'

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
test('an approval keeps the exact command and never offers a permanent rule', () => {
  const command = 'rm -rf /tmp/' + 'a'.repeat(9000)
  const d = toDecision({ kind: 'approval', prompt_id: 'p', execution_generation: 2, command, description: 'delete', why: 'manual',
    choices: ['once', 'deny', 'session', 'always'], runs_on: 'local', created_at: 1, deadline_at: 301 }, { agentId: 'a', conversationId: 'c' })
  expect(d).toMatchObject({ kind: 'approval', action: command, reason: 'delete', why: 'manual', choices: ['once', 'deny', 'session'],
    createdAt: 1000, expiresAt: 301_000, details: { runs_on: 'local' }, groupId: null })
  expect(d.id).toMatch(/^[\w-]{20,}$/)
})
test('an approval without a command shows the whole action Hermes described', () => {
  const d = toDecision({ kind: 'approval', prompt_id: 'p', execution_generation: 1, description: 'Edit file', choices: ['once'], file_diff: { path: 'a' } }, { agentId: 'a', conversationId: 'c' })
  expect(d).toMatchObject({ action: 'Edit file', details: { file_diff: { path: 'a' } } })
})
test('history rows', () => {
  expect(toMessage({ role: 'user', text: 'hi', timestamp: 2, row_id: 7 }, 'x')).toEqual({ id: '7', role: 'user', text: 'hi', at: 2000 })
  expect(toMessage({ role: 'tool', name: 'terminal', context: 'ls', args: { command: 'ls' }, tool_call_id: 'c1' }, 'x'))
    .toEqual({ id: 'c1', role: 'tool', text: '', at: null, tool: { id: 'c1', name: 'terminal', summary: 'ls', args: { command: 'ls' } } })
  expect(toMessage({ role: 'system', text: 'secret prompt' }, 'x')).toBeNull()
})
