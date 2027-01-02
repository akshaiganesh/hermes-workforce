/** Local storage for what Hermes does not keep: the activity timeline, retry keys, upload records and feed positions.
 *  Chats, tasks and groups stay in Hermes. */
import { chmodSync } from 'node:fs'
import Database from 'better-sqlite3'

export type Db = Database.Database

/** Append only: each entry runs once, in order. `devices` and `pairing_codes` are from when the app had a sign-in; nothing uses them. */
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
`, `
  CREATE TABLE decisions (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, body TEXT NOT NULL, state TEXT NOT NULL, answer TEXT, device_id TEXT, answered_by TEXT, ref TEXT,
    asked_at INTEGER NOT NULL, ended_at INTEGER);
  CREATE INDEX decisions_state ON decisions (state, seq);
  CREATE TABLE workforce_stop (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL, device_id TEXT);
  ALTER TABLE workforce_chats ADD COLUMN goal TEXT;
  ALTER TABLE workforce_chats ADD COLUMN group_id TEXT;
  CREATE INDEX workforce_chats_at ON workforce_chats (created_at);
  CREATE TABLE group_topics (group_id TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (group_id, id));
  ALTER TABLE activity ADD COLUMN type TEXT NOT NULL DEFAULT 'chats';
  UPDATE activity SET type = CASE WHEN kind LIKE 'task.%' THEN 'tasks' WHEN kind LIKE 'group.%' THEN 'groups' WHEN kind LIKE 'approval.%' OR kind LIKE 'question.%' THEN 'approvals' WHEN kind LIKE 'device.%' THEN 'devices' ELSE 'chats' END;
  CREATE INDEX activity_type ON activity (type, id);
  CREATE INDEX security_log_task ON security_log (task_id, id);
`, `
  CREATE TABLE team (
    id TEXT PRIMARY KEY, web INTEGER NOT NULL, todo INTEGER NOT NULL, memory INTEGER NOT NULL, result TEXT NOT NULL, active INTEGER NOT NULL, role TEXT NOT NULL,
    touched REAL, created_at INTEGER NOT NULL);
`, `
  CREATE TABLE workforce_settled (id TEXT PRIMARY KEY, at INTEGER NOT NULL);
`, `
  CREATE TABLE workforce_routines (id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, created_at INTEGER NOT NULL);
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
