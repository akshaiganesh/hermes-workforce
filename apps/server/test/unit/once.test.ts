import { expect, test } from 'vitest'
import { openDatabase } from '../../src/db.ts'
import { Once } from '../../src/once.ts'

const make = () => { let now = 0; return { once: new Once(openDatabase(':memory:'), () => now), later: (ms: number) => { now += ms } } }

test('a retry gets the first answer without repeating the work', async () => {
  const { once } = make(); let runs = 0
  const work = async () => ({ n: ++runs })
  expect(await once.run('d', 'key-1', { a: 1 }, work)).toEqual({ n: 1 })
  expect(await once.run('d', 'key-1', { a: 1 }, work)).toEqual({ n: 1 })
})
test('the same key for a different request is refused', async () => {
  const { once } = make()
  await once.run('d', 'key-1', { a: 1 }, async () => 1)
  await expect(once.run('d', 'key-1', { a: 2 }, async () => 2)).rejects.toMatchObject({ code: 'request_id_reused', status: 422 })
})
test('a retry while the first is running is told to wait', async () => {
  const { once } = make(); let finish!: (v: number) => void
  const first = once.run('d', 'key-1', {}, () => new Promise<number>(r => { finish = r }))
  await expect(once.run('d', 'key-1', {}, async () => 2)).rejects.toMatchObject({ code: 'in_progress', status: 409 })
  finish(1); expect(await first).toBe(1)
})
test('a failed attempt can be retried', async () => {
  const { once } = make()
  await expect(once.run('d', 'key-1', {}, async () => { throw new Error('no') })).rejects.toThrow('no')
  expect(await once.run('d', 'key-1', {}, async () => 2)).toBe(2)
})
test('an attempt lost in a crash can be retried after a minute', async () => {
  const { once, later } = make()
  void once.run('d', 'key-1', {}, () => new Promise(() => {}))
  later(61_000)
  expect(await once.run('d', 'key-1', {}, async () => 2)).toBe(2)
})
