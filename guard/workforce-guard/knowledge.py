"""What the workforce knows: facts shared by the whole team, and each specialist's own history of checked work.
One small file beside the guard's records, so resetting those does not erase it. The app reads and corrects the same file."""
import re, sqlite3, time

SHARED, OLD_SECONDS = "shared", 30 * 86_400
SCHEMA = """
CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '', task TEXT NOT NULL DEFAULT '', session TEXT NOT NULL DEFAULT '', author TEXT NOT NULL, state TEXT NOT NULL, at REAL NOT NULL, checked REAL NOT NULL, replaces INTEGER);
CREATE INDEX IF NOT EXISTS entries_owner ON entries(owner, state, id);
CREATE UNIQUE INDEX IF NOT EXISTS entries_history ON entries(owner, kind, title, source) WHERE state = 'active' AND owner <> 'shared';
CREATE VIRTUAL TABLE IF NOT EXISTS entries_text USING fts5(title, text, content='entries', content_rowid='id', tokenize='porter unicode61');
CREATE TRIGGER IF NOT EXISTS entries_added AFTER INSERT ON entries BEGIN INSERT INTO entries_text(rowid, title, text) VALUES (new.id, new.title, new.text); END;
CREATE TRIGGER IF NOT EXISTS entries_removed AFTER DELETE ON entries BEGIN INSERT INTO entries_text(entries_text, rowid, title, text) VALUES ('delete', old.id, old.title, old.text); END;
CREATE TRIGGER IF NOT EXISTS entries_changed AFTER UPDATE OF title, text ON entries BEGIN
  INSERT INTO entries_text(entries_text, rowid, title, text) VALUES ('delete', old.id, old.title, old.text); INSERT INTO entries_text(rowid, title, text) VALUES (new.id, new.title, new.text); END;
"""
COLUMNS = "e.id, e.owner, e.kind, e.title, e.text, e.source, e.checked"


class Knowledge:
    def __init__(self, store): self.store = store # a Store opened with this file and SCHEMA

    def search(self, query, owners, kinds=None, limit=8):
        """Best matches by words. It can miss an entry that says the same in other words."""
        words = list(dict.fromkeys(w for w in re.findall(r"\w+", str(query).casefold()) if len(w) > 2))[:40]
        if not words: return []
        marks = lambda values: ",".join("?" * len(values))
        sql = f"SELECT {COLUMNS} FROM entries_text t JOIN entries e ON e.id = t.rowid WHERE entries_text MATCH ? AND e.state = 'active' AND e.owner IN ({marks(owners)})" + (f" AND e.kind IN ({marks(kinds)})" if kinds else "") + " ORDER BY bm25(entries_text), e.id DESC LIMIT ?"
        rows = self.store.db.execute(sql, (" OR ".join(f'"{w}"' for w in words), *owners, *(kinds or ()), limit)).fetchall()
        return [dict(zip(("id", "owner", "kind", "title", "text", "source", "checked"), r)) for r in rows]

    def remember(self, owner, kind, title, text="", source="", task=""):
        """Checked work of one specialist. Seeing the same thing again only renews its date, and never undoes the user's correction."""
        now = time.time()
        self.store.run("""INSERT INTO entries(owner, kind, title, text, source, task, author, state, at, checked) VALUES(?,?,?,?,?,?,?,'active',?,?)
            ON CONFLICT(owner, kind, title, source) WHERE state = 'active' AND owner <> 'shared' DO UPDATE SET checked = excluded.checked, task = excluded.task, text = CASE WHEN author = 'user' THEN text ELSE excluded.text END""",
            owner, kind, title[:200], text, source, task, owner, now, now)

    def share(self, author, kind, title, text, source="", task="", session="", proposed=False, replaces=None):
        now, c = time.time(), self.store.db
        c.execute("BEGIN IMMEDIATE")
        try:
            if replaces and not c.execute("SELECT 1 FROM entries WHERE id=? AND owner=? AND state='active'", (replaces, SHARED)).fetchone(): raise ValueError("there is no shared entry with that number")
            if replaces and not proposed: c.execute("UPDATE entries SET state='replaced' WHERE id=?", (replaces,))
            new = c.execute("INSERT INTO entries(owner, kind, title, text, source, task, session, author, state, at, checked, replaces) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", (SHARED, kind, title[:200], text, source, task, session, author, "proposed" if proposed else "active", now, now, replaces)).lastrowid
            c.execute("COMMIT"); return new
        except Exception: c.execute("ROLLBACK"); raise


def described(entry, now=None):
    now = now or time.time(); old = now - entry["checked"] > OLD_SECONDS
    return {"id": entry["id"], "from": "shared" if entry["owner"] == SHARED else "your history", "kind": entry["kind"], "title": entry["title"], "text": entry["text"], **({"source": entry["source"]} if entry["source"] else {}),
            "last_checked": time.strftime("%Y-%m-%d", time.localtime(entry["checked"])), **({"note": "older than 30 days: check again before use"} if old else {})}
