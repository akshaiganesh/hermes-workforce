import { RequestId } from '@workforce/protocol'
import { expect, test } from 'vitest'
import { Attempt } from '../../src/api/attempt.ts'

/** Requests that are answered by hand. */
const line = () => { const sent: { id: string; answer: (v: string) => void; fail: () => void }[] = []; return { sent, act: (id: string) => new Promise<string>((answer, no) => sent.push({ id, answer, fail: () => no(new Error('lost')) })) } }

test('pressing again after a failure repeats the same action, so it can only happen once', async () => {
  const attempt = new Attempt(), { sent, act } = line(), first = attempt.run({ text: 'Go' }, act); sent[0]!.fail(); await expect(first).rejects.toThrow('lost'); void attempt.run({ text: 'Go' }, act)
  expect(sent[0]!.id).toMatch(new RegExp((RequestId as unknown as { pattern: string }).pattern)); expect(sent[1]!.id).toBe(sent[0]!.id)
})
test('a double click sends one request, and both clicks get its answer', async () => {
  const attempt = new Attempt(), { sent, act } = line(), both = [attempt.run({ text: 'Go' }, act), attempt.run({ text: 'Go' }, act)]; expect(sent).toHaveLength(1); sent[0]!.answer('made'); expect(await Promise.all(both)).toEqual(['made', 'made'])
})
test('something else is another action, also while the first one runs; its end does not mix them up', async () => {
  const attempt = new Attempt(), { sent, act } = line(), first = attempt.run({ text: 'Go' }, act), second = attempt.run({ text: 'Stop' }, act); expect(sent[1]!.id).not.toBe(sent[0]!.id)
  sent[0]!.answer('1'); await first; sent[1]!.fail(); await expect(second).rejects.toThrow(); void attempt.run({ text: 'Stop' }, act); expect(sent[2]!.id).toBe(sent[1]!.id)
})
test('the same words again after it worked are a new action', async () => {
  const attempt = new Attempt(), { sent, act } = line(), first = attempt.run({ text: 'Yes' }, act); sent[0]!.answer('1'); await first; void attempt.run({ text: 'Yes' }, act); expect(sent[1]!.id).not.toBe(sent[0]!.id)
})
