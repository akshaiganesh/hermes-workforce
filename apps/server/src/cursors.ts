import type { Db } from './db.ts'

/** How far each Hermes feed has been read, so a restart continues where it stopped. */
export class Cursors {
  constructor(private readonly db: Db) {}
  get(feed: string): number | null {
    return (this.db.prepare('SELECT position FROM cursors WHERE feed = ?').get(feed) as { position: number } | undefined)?.position ?? null
  }
  set(feed: string, position: number) {
    this.db.prepare('INSERT INTO cursors VALUES (?, ?) ON CONFLICT (feed) DO UPDATE SET position = excluded.position').run(feed, position)
  }
}
