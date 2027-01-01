import { afterEach, expect, test, vi } from 'vitest'
import { lookOf, moodOf } from '../../src/parts/Avatar.tsx'
import { needsMoment, runOf, type Line } from '../../src/parts/Bubble.tsx'
import { formatMoment, formatShort } from '../../src/ui/Time.tsx'

const at = (text: string) => new Date(text).getTime(), NOW = at('2026-06-10T12:00:00')

test('a list shows the clock today, then the day, then the date', () => {
  const short = (text: string) => formatShort(at(text), NOW, 'en-US')
  expect(short('2026-06-10T09:05:00')).toMatch(/^9:05\sAM$/); expect(short('2026-06-09T23:59:00')).toBe('Yesterday'); expect(short('2026-06-08T12:00:00')).toBe('Monday'); expect(short('2026-06-03T12:00:00')).toBe('Jun 3')
})
test('between messages the day comes with the clock, and an old year is named', () => {
  const moment = (text: string) => formatMoment(at(text), NOW, 'en-US')
  expect(moment('2026-06-10T09:05:00')).toMatch(/^9:05\sAM$/); expect(moment('2026-06-09T09:05:00')).toMatch(/^Yesterday 9:05\sAM$/); expect(moment('2025-06-09T09:05:00')).toMatch(/^Jun 9, 2025 9:05\sAM$/)
})
test('a time is shown at the start, after a long silence and on a new day, and not for a message without one', () => {
  const ten = at('2026-06-10T10:00:00')
  expect([needsMoment(ten, undefined), needsMoment(ten, null), needsMoment(ten + 60_000, ten), needsMoment(ten + 3_600_001, ten), needsMoment(at('2026-06-11T00:01:00'), at('2026-06-10T23:59:00')), needsMoment(null, ten)]).toEqual([true, true, false, true, true, false])
})
test('messages of the same one form a run; another agent in a group starts a new one', () => {
  const line = (side: Line['side'], who: string | null): Line => ({ side, who, at: null }), scout = line('agent', 'scout')
  expect(runOf(scout, line('user', null), scout)).toEqual({ first: true, last: false }); expect(runOf(scout, scout, line('agent', 'writer'))).toEqual({ first: false, last: true }); expect(runOf(scout, undefined, undefined)).toEqual({ first: true, last: true })
})
test('an agent always looks the same, and the first four differ', () => {
  expect(lookOf('some-agent')).toEqual(lookOf('some-agent'))
  expect(new Set(['default', 'scout', 'qualifier', 'writer'].map(id => JSON.stringify(lookOf(id)))).size).toBe(4)
  expect([moodOf('busy'), moodOf('waiting'), moodOf('offline'), moodOf('disabled'), moodOf(undefined)]).toEqual(['working', 'waiting', 'off', 'off', 'idle'])
})

test('a face that the user chose is used, and one that cannot be drawn is not', () => {
  expect(lookOf('scout', { shape: 'star', colour: 'red' })).toEqual({ shape: 'star', colour: 'red' })
  for (const bad of [{ shape: 'toString', colour: 'red' }, { shape: 'star', colour: 'url(x)' }, {}]) expect(lookOf('scout', bad)).toEqual(lookOf('scout'))
})

/** A browser with this in its storage, or with none at all. */
async function started(saved: string | null, blocked = false) {
  const store = new Map(saved === null ? [] : [['workforce.look', saved]]), style = { colorScheme: '' }, refuse = () => { throw new Error('blocked') }
  vi.resetModules(); vi.stubGlobal('localStorage', blocked ? { getItem: refuse, setItem: refuse } : { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
  vi.stubGlobal('document', { documentElement: { style } }); vi.stubGlobal('window', { addEventListener: () => undefined })
  const prefs = await import('../../src/parts/prefs.ts'); prefs.startPrefs()
  return { ...prefs, style, saved: () => store.has('workforce.look') ? JSON.parse(store.get('workforce.look')!) as Record<string, unknown> : null }
}
afterEach(() => { vi.unstubAllGlobals() })

test('opening the app stores nothing; a choice is stored and used at the next start', async () => {
  const first = await started(null); expect([first.saved(), first.style.colorScheme]).toEqual([null, '']); first.setPrefs({ theme: 'dark' }); expect(first.style.colorScheme).toBe('dark')
  expect((await started(JSON.stringify(first.saved()))).style.colorScheme).toBe('dark')
})
test('damaged, strange or blocked storage only costs the look', async () => {
  for (const text of ['{', 'null', '{"theme":"url(x)","pinned":"scout","hidden":[1,"writer"]}']) expect((await started(text)).style.colorScheme).toBe('')
  const strange = await started('{"theme":"x","pinned":"scout","hidden":[1,"writer"]}'); strange.setPrefs({ compact: true }); expect(strange.saved()).toEqual({ theme: 'system', compact: true, pinned: null, hidden: ['writer'], looks: {}, width: 280, spelling: true, ctrlSends: false })
  const none = await started(null, true); none.setPrefs({ theme: 'light' }); expect(none.style.colorScheme).toBe('light')
})
test('unpairing forgets which agents were pinned or hidden, and keeps the theme', async () => {
  const app = await started('{"theme":"dark","pinned":["scout"],"hidden":["writer"],"looks":{"scout":{"shape":"star","colour":"red"}}}'); app.forgetPlaces(); expect(app.saved()).toEqual({ theme: 'dark', compact: false, pinned: null, hidden: [], looks: {}, width: 280, spelling: true, ctrlSends: false })
})
test('a chosen face is stored by agent, can be taken back, and strange ones are dropped', async () => {
  const app = await started('{"looks":{"scout":{"shape":"star","colour":"red"},"writer":{"shape":1},"x":null}}'); app.setLook('qualifier', { shape: 'hex', colour: 'blue' })
  expect(app.saved()!.looks).toEqual({ scout: { shape: 'star', colour: 'red' }, qualifier: { shape: 'hex', colour: 'blue' } }); app.setLook('scout', null); expect(app.saved()!.looks).toEqual({ qualifier: { shape: 'hex', colour: 'blue' } })
})
