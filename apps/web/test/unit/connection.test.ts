import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { LiveConnection } from '../../src/live/connection.ts'

/** Stands in for the browser's WebSocket so that time and failures can be controlled. The real one is used in test/e2e. */
class FakeSocket {
  static all: FakeSocket[] = []
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  closed = false
  readonly sent: any[] = []
  send(text: string) { if (this.closed) throw new Error('closed'); this.sent.push(JSON.parse(text)) }
  constructor() { FakeSocket.all.push(this) }
  close() { this.closed = true }
  says(message: object) { this.onmessage?.({ data: JSON.stringify(message) }) }
  drops(code = 1006) { this.onclose?.({ code }) }
}
const latest = () => FakeSocket.all.at(-1)!
const up = (hermes = 'connected') => latest().says({ type: 'status', hermes })

let paired: boolean, readies: number, live: LiveConnection
beforeEach(() => {
  vi.useFakeTimers()
  FakeSocket.all = []; paired = true; readies = 0
  live = new LiveConnection({ open: () => new FakeSocket() as never, isPaired: async () => paired, onReady: () => { readies++ }, random: () => 0.5 })
  live.start()
  vi.advanceTimersByTime(0)
})
afterEach(() => { live.stop(); vi.useRealTimers() })

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

test('connecting until the backend says how Hermes is', () => {
  expect(live.state).toEqual({ link: 'connecting', hermes: null })
  up()
  expect(live.state).toEqual({ link: 'open', hermes: 'connected' })
  expect(readies).toBe(1)
})

test('Hermes going away and coming back; coming back means everything may have changed', () => {
  up(); up('disconnected')
  expect(live.state).toEqual({ link: 'open', hermes: 'disconnected' })
  expect(readies).toBe(1)
  up()
  expect(readies).toBe(2)
})

test('a dropped link is retried after 1, 2, 4 … and at most 30 seconds', async () => {
  up()
  latest().drops()
  for (const wait of [1, 2, 4, 8, 16, 30, 30]) {
    await settle()
    expect(live.state.link).toBe('waiting')
    const before = FakeSocket.all.length
    await settle(wait * 1000 - 1)
    expect(FakeSocket.all.length, `before ${wait} s`).toBe(before)
    await settle(1)
    expect(FakeSocket.all.length, `after ${wait} s`).toBe(before + 1)
    latest().drops()
  }
})

test('waits differ between browsers, so they do not all return at once', async () => {
  const waits = [0, 1].map(r => new LiveConnection({ open: () => new FakeSocket() as never, isPaired: async () => true, onReady() {}, random: () => r }).waitMs(1))
  expect(waits).toEqual([750, 1250])
})

test('a good connection resets the waiting time and announces that events may have been missed', async () => {
  up()
  for (const wait of [1, 2, 4, 8]) { latest().drops(); await settle(wait * 1000) }
  up()
  expect(readies).toBe(2)
  latest().drops()
  await settle(1000)
  expect(FakeSocket.all).toHaveLength(6)
})

test('stays "waiting" while a retry is in progress, so the screen does not flicker', async () => {
  up(); latest().drops(); await settle(1000)
  expect(live.state.link).toBe('waiting')
})

test('retry now skips the wait, and does nothing when connected', async () => {
  up(); live.retryNow()
  expect(FakeSocket.all).toHaveLength(1)
  latest().drops(); await settle()
  live.retryNow(); await settle()
  expect(FakeSocket.all).toHaveLength(2)
  await settle(5000)
  expect(FakeSocket.all).toHaveLength(2) // the cancelled wait does not open another
})

test('being removed stops everything', async () => {
  up(); latest().drops(4401); await settle(60_000)
  expect(live.state.link).toBe('unpaired')
  expect(FakeSocket.all).toHaveLength(1)
})

test('a refused connection asks whether this device is still paired', async () => {
  paired = false
  latest().drops(); await settle(60_000)
  expect(live.state.link).toBe('unpaired')
  expect(FakeSocket.all).toHaveLength(1)
})

test.each([1001, 1013])('close code %i reconnects', async code => {
  up(); latest().drops(code); await settle(1000)
  expect(FakeSocket.all).toHaveLength(2)
})

test('a connection attempt that never answers is given up and retried', async () => {
  await settle(10_000)
  expect(latest().closed).toBe(true)
  await settle(1000)
  expect(FakeSocket.all).toHaveLength(2)
})

test('stop closes the link and nothing happens afterwards', async () => {
  up(); const socket = latest(); live.stop()
  expect(socket.closed).toBe(true)
  socket.drops(); await settle(60_000)
  expect(FakeSocket.all).toHaveLength(1)
})

test('stopping before the first attempt opens nothing (React starts twice in development)', async () => {
  FakeSocket.all = []
  const l = new LiveConnection({ open: () => new FakeSocket() as never, isPaired: async () => true, onReady() {} })
  l.start(); l.stop(); l.start(); await settle()
  expect(FakeSocket.all).toHaveLength(1)
  l.stop()
})

test('tells subscribers only about real changes', () => {
  const seen: string[] = []
  const off = live.subscribe(() => seen.push(live.state.link))
  up(); up()
  expect(seen).toEqual(['open'])
  off(); up('disconnected')
  expect(seen).toHaveLength(1)
})

test('a message it cannot read does not break the link', () => {
  latest().onmessage?.({ data: 'not json' })
  up()
  expect(live.state.link).toBe('open')
})

// ---- Events and watched conversations -------------------------------------------------------------------------------

const watch = (id: string) => ({ type: 'watch', agentId: 'scout', conversationId: id })
const unwatch = (id: string) => ({ ...watch(id), type: 'unwatch' })

test('passes on every event in order, and stops when asked', () => {
  const seen: unknown[] = []
  const off = live.onEvent(e => seen.push(e))
  up()
  latest().says({ type: 'conversations.changed', agentId: 'scout' }); latest().says({ type: 'decision.settled', id: 'd1' })
  off(); latest().says({ type: 'decision.settled', id: 'd2' })
  expect(seen).toEqual([{ type: 'status', hermes: 'connected' }, { type: 'conversations.changed', agentId: 'scout' }, { type: 'decision.settled', id: 'd1' }])
})

test('one listener that fails does not keep an event from the others', () => {
  const seen: string[] = []
  const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
  live.onEvent(() => { throw new Error('broken page') }); live.onEvent(e => seen.push(e.type))
  up()
  expect(seen).toEqual(['status'])
  expect(reported).toHaveBeenCalledOnce()
  reported.mockRestore()
})

test('a conversation asked for before the link works is asked for once it does', () => {
  live.watch('scout', 'c1')
  expect(latest().sent).toEqual([])
  up()
  expect(latest().sent).toEqual([watch('c1')])
})

test('asked for while connected: at once. Leaving stops it', () => {
  up(); const leave = live.watch('scout', 'c1')
  leave(); leave()
  expect(latest().sent).toEqual([watch('c1'), unwatch('c1')])
})

test('two parts of the page on one conversation: each gets the current state, and it ends with the last one', () => {
  up(); const first = live.watch('scout', 'c1'), second = live.watch('scout', 'c1')
  first()
  expect(latest().sent).toEqual([watch('c1'), watch('c1')])
  second()
  expect(latest().sent.at(-1)).toEqual(unwatch('c1'))
})

test('after a lost link, what is still open is asked for again, and nothing else', async () => {
  up(); live.watch('scout', 'c1'); live.watch('scout', 'c2')()
  latest().drops(); await settle(1000); up()
  expect(latest().sent).toEqual([watch('c1')])
})

test('leaving while the link is lost needs no message', async () => {
  up(); const leave = live.watch('scout', 'c1')
  latest().drops(); leave(); await settle(1000); up()
  expect(latest().sent).toEqual([])
})

test('Hermes returning asks again, because opening may have failed while it was away', () => {
  up('disconnected'); live.watch('scout', 'c1'); up()
  expect(latest().sent).toEqual([watch('c1'), watch('c1')])
})

// ---- Sleep ----------------------------------------------------------------------------------------------------------

/** Timers stand still while a computer sleeps; the clock does not. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms)

test('after the computer slept, a link that looks alive is replaced at once and without a warning', async () => {
  up(); live.watch('scout', 'c1'); const before = latest()
  sleep(3_600_000); live.wake(); await settle()
  expect(before.closed).toBe(true)
  expect(FakeSocket.all).toHaveLength(2)
  expect(live.state.link).toBe('open')
  up()
  expect(latest().sent).toEqual([watch('c1')])
  expect(readies).toBe(2)
})

test('it notices sleep by itself when nothing says that the page is shown again', async () => {
  up(); sleep(3_600_000); await settle(15_000)
  expect(FakeSocket.all).toHaveLength(2)
})

test('when the replacement does not answer, the link is reported as lost', async () => {
  up(); sleep(3_600_000); live.wake(); await settle(10_000)
  expect(live.state.link).toBe('waiting')
})

test('watching while the replacement is not ready is not lost', async () => {
  up(); sleep(3_600_000); live.wake(); await settle()
  live.watch('scout', 'c1')
  expect(latest().sent).toEqual([])
  up()
  expect(latest().sent).toEqual([watch('c1')])
})

test('switching to another tab and back keeps the link; a background tab with slow timers does too', async () => {
  up(); await settle(20_000); live.wake()
  for (let minute = 0; minute < 5; minute++) { sleep(45_000); await settle(15_000) }
  expect(FakeSocket.all).toHaveLength(1)
})

test('waking while waiting retries at once', async () => {
  up(); latest().drops(); await settle(); live.wake(); await settle()
  expect(FakeSocket.all).toHaveLength(2)
})

test('waking after this device was removed does nothing', async () => {
  up(); latest().drops(4401); sleep(3_600_000); live.wake(); await settle(60_000)
  expect(FakeSocket.all).toHaveLength(1)
})
