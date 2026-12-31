import { beforeEach, expect, test } from 'vitest'
import { Auth } from '../../src/auth.ts'
import { openDatabase } from '../../src/db.ts'

let now: number, auth: Auth
beforeEach(() => { now = 1_000_000; auth = new Auth(openDatabase(':memory:'), () => now) })

test('a pairing code gives a device a token that signs it in', () => {
  const { deviceId, token } = auth.pair(auth.createCode(), 'Phone')
  expect(auth.authenticate(token)).toBe(deviceId)
  expect(auth.devices(deviceId)).toMatchObject([{ name: 'Phone', current: true }])
})
test('codes may be typed in lower case with spaces or dashes', () => {
  const code = auth.createCode()
  expect(auth.pair(` ${code.toLowerCase().replace('-', ' ')} `, 'Phone').token).toBeTruthy()
})
test('a code works once', () => {
  const code = auth.createCode()
  auth.pair(code, 'Phone')
  expect(() => auth.pair(code, 'Other')).toThrow(expect.objectContaining({ code: 'bad_code', status: 401 }))
})
test('a code expires after ten minutes', () => {
  const code = auth.createCode()
  now += 10 * 60_000 + 1
  expect(() => auth.pair(code, 'Phone')).toThrow(expect.objectContaining({ code: 'bad_code' }))
})
test('five wrong guesses cancel every open code', () => {
  const code = auth.createCode()
  for (let i = 0; i < 5; i++) expect(() => auth.pair('AAAA-AAAA', 'x')).toThrow()
  expect(() => auth.pair(code, 'Phone')).toThrow(expect.objectContaining({ code: 'bad_code' }))
})
test('a revoked device is signed out', () => {
  const { deviceId, token } = auth.pair(auth.createCode(), 'Phone')
  expect(auth.revoke(deviceId)).toBe(true)
  expect(auth.authenticate(token)).toBeNull()
  expect(auth.revoke(deviceId)).toBe(false)
})
test('a device unused for 90 days is signed out', () => {
  const { token } = auth.pair(auth.createCode(), 'Phone')
  now += 89 * 86_400_000
  expect(auth.authenticate(token)).toBeTruthy()
  now += 91 * 86_400_000
  expect(auth.authenticate(token)).toBeNull()
})
test('neither codes nor tokens are stored in readable form', () => {
  const db = openDatabase(':memory:'); const a = new Auth(db, () => now)
  const code = a.createCode(); const { token } = a.pair(a.createCode(), 'Phone')
  const stored = JSON.stringify([db.prepare('SELECT * FROM pairing_codes').all(), db.prepare('SELECT * FROM devices').all()])
  expect(stored).not.toContain(code.replace('-', ''))
  expect(stored).not.toContain(token)
})
