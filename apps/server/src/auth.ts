/** Device pairing. A one-time code, printed on this computer, is exchanged for a token that only that device holds.
 *  Only hashes are stored. */
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { Device } from '@workforce/protocol'
import type { Db } from './db.ts'
import { AppError } from './errors.ts'

const CODE_LIFE_MS = 10 * 60_000
const DEVICE_IDLE_MS = 90 * 86_400_000
const MAX_WRONG_GUESSES = 5
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ' // no 0/O, 1/I/L, U

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const badCode = () => new AppError('bad_code', 401, 'That code is wrong or has expired. Make a new one on the computer running Hermes.')

export class Auth {
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  createCode(): string {
    const letters = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
    this.db.prepare('INSERT INTO pairing_codes (code_hash, expires_at) VALUES (?, ?)').run(hash(letters), this.now() + CODE_LIFE_MS)
    return `${letters.slice(0, 4)}-${letters.slice(4)}`
  }

  pair(code: string, name: string): { deviceId: string; token: string } {
    const now = this.now()
    const paired = this.db.transaction(() => {
      this.db.prepare('DELETE FROM pairing_codes WHERE expires_at < ? OR wrong_guesses >= ?').run(now, MAX_WRONG_GUESSES)
      const used = this.db.prepare('DELETE FROM pairing_codes WHERE code_hash = ?').run(hash(code.toUpperCase().replace(/[^A-Z0-9]/g, '')))
      if (!used.changes) {
        this.db.prepare('UPDATE pairing_codes SET wrong_guesses = wrong_guesses + 1').run()
        return null
      }
      const deviceId = randomUUID(), token = randomBytes(32).toString('base64url')
      this.db.prepare('INSERT INTO devices VALUES (?, ?, ?, ?, ?)').run(deviceId, name, hash(token), now, now)
      return { deviceId, token }
    }).immediate()
    if (!paired) throw badCode()
    return paired
  }

  /** The device this token belongs to, or null. */
  authenticate(token: string): string | null {
    const now = this.now()
    const row = this.db.prepare('SELECT id, last_seen_at FROM devices WHERE token_hash = ?').get(hash(token)) as { id: string; last_seen_at: number } | undefined
    if (!row || now - row.last_seen_at > DEVICE_IDLE_MS) return null
    if (now - row.last_seen_at > 60_000) this.db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').run(now, row.id)
    return row.id
  }

  devices(current: string): Device[] {
    const rows = this.db.prepare('SELECT id, name, created_at, last_seen_at FROM devices ORDER BY last_seen_at DESC').all() as any[]
    return rows.map(r => ({ id: r.id, name: r.name, createdAt: r.created_at, lastSeenAt: r.last_seen_at, current: r.id === current }))
  }

  nameOf(deviceId: string): string { return (this.db.prepare('SELECT name FROM devices WHERE id = ?').get(deviceId) as { name: string } | undefined)?.name ?? 'A removed device' }

  revoke(deviceId: string): boolean {
    return this.db.prepare('DELETE FROM devices WHERE id = ?').run(deviceId).changes > 0
  }
}
