/** Local storage for what Hermes does not keep: devices, the activity timeline, retry keys, upload records and feed positions.
 *  Chats, tasks and groups stay in Hermes. */
import { chmodSync } from 'node:fs'
import Database from 'better-sqlite3'

export type Db = Database.Database

/** Append only: each entry runs once, in order. */
const MIGRATIONS = [`
  CREATE TABLE devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL);
  CREATE TABLE pairing_codes (code_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, wrong_guesses INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT, source_key TEXT NOT NULL UNIQUE, at INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
    agent_id TEXT, conversation_id TEXT, group_id TEXT, task_id TEXT);
  CREATE INDEX activity_agent ON activity (agent_id, id);
  CREATE INDEX activity_at ON activity (at);
  CREATE TABLE request_keys (device_id TEXT NOT NULL, key TEXT NOT NULL, hash TEXT NOT NULL, response TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (device_id, key));
  CREATE TABLE attachments (
    id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, conversation_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
    mime TEXT NOT NULL, size INTEGER NOT NULL, ref TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE cursors (feed TEXT PRIMARY KEY, position INTEGER NOT NULL);
`, `
  CREATE TABLE workforce_chats (id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, created_at INTEGER NOT NULL, closed_at INTEGER);
  CREATE TABLE workforce_tasks (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE guard_records (id INTEGER PRIMARY KEY CHECK (id = 1), uid TEXT NOT NULL, audit_id INTEGER NOT NULL);
  CREATE TABLE security_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, source_key TEXT NOT NULL UNIQUE, at INTEGER NOT NULL, agent_id TEXT, surface TEXT,
    conversation_id TEXT, task_id TEXT, tool TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL);
  CREATE INDEX security_log_decision ON security_log (decision, id);
  CREATE INDEX security_log_at ON security_log (at);
`]

export function openDatabase(path: string): Db {
  const db = new Database(path)
  if (path !== ':memory:') chmodSync(path, 0o600)
  db.pragma('journal_mode = WAL')
  db.pragma('busy_timeout = 5000')
  db.transaction(() => {
    for (let v = db.pragma('user_version', { simple: true }) as number; v < MIGRATIONS.length; v++) {
      db.exec(MIGRATIONS[v]!)
      db.pragma(`user_version = ${v + 1}`)
    }
  }).immediate()
  return db
}
