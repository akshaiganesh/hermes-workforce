/** Makes a retried request return the first answer instead of doing the work again. For actions Hermes has no request id for. */
import { createHash } from 'node:crypto'
import type { Db } from './db.ts'
import { AppError } from './errors.ts'

const ABANDONED_MS = 60_000
const KEEP_MS = 86_400_000

export class Once {
  /** Work of this process that has not ended. However long it takes, it is not abandoned. */
  private readonly running = new Set<string>()
  constructor(private readonly db: Db, private readonly now: () => number = Date.now) {}

  async run<T>(deviceId: string, key: string, request: unknown, work: () => Promise<T>): Promise<T> {
    const now = this.now()
    const hash = createHash('sha256').update(JSON.stringify(request)).digest('hex')
    const id = JSON.stringify([deviceId, key])
    this.db.prepare('DELETE FROM request_keys WHERE created_at < ?').run(now - KEEP_MS)
    if (!this.running.has(id)) this.db.prepare('DELETE FROM request_keys WHERE device_id = ? AND key = ? AND response IS NULL AND created_at < ?').run(deviceId, key, now - ABANDONED_MS)
    const claimed = this.db.prepare('INSERT INTO request_keys (device_id, key, hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').run(deviceId, key, hash, now)
    if (!claimed.changes) {
      const first = this.db.prepare('SELECT hash, response FROM request_keys WHERE device_id = ? AND key = ?').get(deviceId, key) as { hash: string; response: string | null }
      if (first.hash !== hash) throw new AppError('request_id_reused', 422, 'This request id was already used for something else.')
      if (first.response === null) throw new AppError('in_progress', 409, 'The first attempt is still running. Try again shortly.')
      return JSON.parse(first.response)
    }
    this.running.add(id)
    try {
      const response = await work()
      this.db.prepare('UPDATE request_keys SET response = ? WHERE device_id = ? AND key = ?').run(JSON.stringify(response ?? null), deviceId, key)
      return response
    } catch (error) {
      this.db.prepare('DELETE FROM request_keys WHERE device_id = ? AND key = ?').run(deviceId, key)
      throw error
    } finally { this.running.delete(id) }
  }
}
