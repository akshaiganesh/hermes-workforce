import { RequestId } from '@workforce/protocol'
import { expect, test } from 'vitest'
import { Attempt } from '../../src/api/attempt.ts'

test('pressing again after a failure repeats the same action, so it can only happen once', () => {
  const attempt = new Attempt(), first = attempt.id({ text: 'Go' })
  expect(first).toMatch(new RegExp((RequestId as unknown as { pattern: string }).pattern))
  expect(attempt.id({ text: 'Go' })).toBe(first)
})
test('something else is another action', () => {
  const attempt = new Attempt(), first = attempt.id({ text: 'Go' })
  expect(attempt.id({ text: 'Stop' })).not.toBe(first)
})
test('the same words again after it worked are a new action', () => {
  const attempt = new Attempt(), first = attempt.id({ text: 'Yes' })
  attempt.done()
  expect(attempt.id({ text: 'Yes' })).not.toBe(first)
})
