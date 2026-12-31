import { expect, test } from 'vitest'
import { Latest } from '../../src/latest.ts'

test('a change during a run causes exactly one more run', async () => {
  const latest = new Latest(); let runs = 0
  const work = async () => { runs++; await new Promise(r => setTimeout(r, 10)) }
  await Promise.all([latest.run('g', work), latest.run('g', work), latest.run('g', work)])
  expect(runs).toBe(2)
  await latest.run('g', work); expect(runs).toBe(3)
})
test('different keys do not wait for each other, and a failure does not block the next run', async () => {
  const latest = new Latest(); const done: string[] = []
  void latest.run('slow', () => new Promise(() => {}))
  await latest.run('a', async () => { throw new Error('x') })
  await latest.run('a', async () => { done.push('a') })
  expect(done).toEqual(['a'])
})
