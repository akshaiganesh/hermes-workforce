"""The records the guard and the Workforce backend share: one small SQLite file in Hermes's home.
The backend writes lease, chats, tasks, team and routines. The guard writes the rest."""
import os, sqlite3, threading, time

LEASE_SECONDS = 20
SCHEMA = """
CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1), uid TEXT);
INSERT OR IGNORE INTO meta VALUES(1, lower(hex(randomblob(16))));
CREATE TABLE IF NOT EXISTS lease(id INTEGER PRIMARY KEY CHECK(id=1), expires REAL, code TEXT);
CREATE TABLE IF NOT EXISTS chats(session TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, fingerprint TEXT);
CREATE TABLE IF NOT EXISTS team(id TEXT PRIMARY KEY, web INTEGER, todo INTEGER, memory INTEGER, result TEXT, active INTEGER, role TEXT);
CREATE TABLE IF NOT EXISTS routines(job TEXT PRIMARY KEY, agent TEXT);
CREATE TABLE IF NOT EXISTS scheduled(session TEXT PRIMARY KEY, job TEXT);
CREATE TABLE IF NOT EXISTS loads(pid INTEGER, agent TEXT, code TEXT, at REAL, PRIMARY KEY(pid, agent));
CREATE TABLE IF NOT EXISTS created(task TEXT PRIMARY KEY, session TEXT);
CREATE TABLE IF NOT EXISTS runs(run TEXT PRIMARY KEY, task TEXT, agent TEXT, pid INTEGER, code TEXT, started REAL, ended REAL, cpu_s REAL, rss_mb REAL);
CREATE TABLE IF NOT EXISTS handoffs(task TEXT PRIMARY KEY, digest TEXT, at REAL);
CREATE TABLE IF NOT EXISTS pages(run TEXT, url TEXT, body TEXT);
CREATE TABLE IF NOT EXISTS problems(run TEXT, what TEXT);
CREATE TABLE IF NOT EXISTS notes(task TEXT PRIMARY KEY, why TEXT);
CREATE TABLE IF NOT EXISTS rooms(session TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS asks(ref TEXT PRIMARY KEY, at REAL, session TEXT, call TEXT, agent TEXT, tool TEXT, args TEXT, reason TEXT, choice TEXT, ok INTEGER);
CREATE TABLE IF NOT EXISTS outcomes(id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL, session TEXT, command TEXT, choice TEXT);
CREATE TABLE IF NOT EXISTS received(task TEXT, run TEXT, source TEXT, entry INTEGER, text TEXT);
CREATE INDEX IF NOT EXISTS received_task ON received(task);
CREATE TABLE IF NOT EXISTS taint(session TEXT PRIMARY KEY, why TEXT);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL, agent TEXT, surface TEXT, session TEXT, task TEXT, run TEXT, tool TEXT, decision TEXT, reason TEXT);
CREATE INDEX IF NOT EXISTS audit_run ON audit(run, decision);
"""
KEEP = {"audit": "at", "asks": "at", "outcomes": "at", "loads": "at"}


class Store:
    """One connection per thread: Hermes calls hooks from several."""
    def __init__(self, path, schema=SCHEMA):
        self.path, self.schema, self._local, self._all = path, schema, threading.local(), []
        try: self._prepare()
        except (OSError, sqlite3.Error): pass # Hermes drops a plugin that fails to load, and with it every check. Each use fails instead, which refuses.
    def _prepare(self):
        self.path.parent.mkdir(mode=0o700, exist_ok=True)
        c = self.db; self.path.chmod(0o600)
        if self.schema is not SCHEMA: return
        old = time.time() - 30 * 86_400
        for table, column in KEEP.items(): c.execute(f"DELETE FROM {table} WHERE {column} < ?", (old,))
        c.execute("DELETE FROM pages WHERE run IN (SELECT run FROM runs WHERE started < ?)", (old,))

    @property
    def db(self):
        c = getattr(self._local, "c", None)
        try: file = os.stat(self.path).st_ino
        except FileNotFoundError: file = None
        if c is None or file != self._local.file: # first use in this thread, or the file was deleted or replaced
            c = sqlite3.connect(self.path, timeout=5, isolation_level=None, check_same_thread=False); self._all.append(c)
            c.execute("PRAGMA journal_mode=WAL"); c.executescript(self.schema)
            self._local.c, self._local.file = c, os.stat(self.path).st_ino # only once it works, so a damaged file is tried again
        return c
    def close(self):
        for c in self._all: c.close()
        self._all.clear(); self._local = threading.local()

    def one(self, sql, *args): return self.db.execute(sql, args).fetchone()
    def run(self, sql, *args): self.db.execute(sql, args)
    def lease_problem(self, code):
        row = self.one("SELECT expires, code FROM lease"); now = time.time()
        if not row or row[0] < now: return "the Workforce backend is not confirming that the guard is healthy"
        if row[0] > now + 6 * LEASE_SECONDS: return "the backend's confirmation is not valid"
        if row[1] != code: return "this guard is not the version the backend expects; Hermes must be restarted"
