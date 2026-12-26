PRAGMA journal_mode=WAL;
PRAGMA synchronous=FULL;
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, icon TEXT NOT NULL, private INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS space_bin(space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE, stamp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id), name TEXT NOT NULL COLLATE NOCASE,
  created INTEGER NOT NULL, modified INTEGER NOT NULL, archived INTEGER DEFAULT 0, favorite INTEGER DEFAULT 0, data TEXT DEFAULT '{}', UNIQUE(space,name));
CREATE TABLE IF NOT EXISTS studio_drafts(project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, modified INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(project,kind));
CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL, draft TEXT DEFAULT '', created INTEGER, modified INTEGER, refs TEXT DEFAULT '[]');
CREATE INDEX IF NOT EXISTS chat_project ON chats(project,modified);
CREATE TABLE IF NOT EXISTS context_controls(
  chat TEXT PRIMARY KEY NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
  revoked INTEGER NOT NULL CHECK(revoked IN (0,1)));
CREATE TABLE IF NOT EXISTS messages(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
 role TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL, status TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}');
CREATE INDEX IF NOT EXISTS message_order ON messages(chat,seq);
CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), title TEXT NOT NULL, content TEXT NOT NULL, kind TEXT NOT NULL, modified INTEGER NOT NULL,
  rev INTEGER NOT NULL, hash TEXT NOT NULL, excluded INTEGER NOT NULL DEFAULT 0, favorite INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS note_project ON notes(project,modified);
CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(id UNINDEXED,project UNINDEXED,title,content,tokenize='unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS versions(id TEXT NOT NULL, rev INTEGER NOT NULL, modified INTEGER, data TEXT NOT NULL, PRIMARY KEY(id,rev));
CREATE TABLE IF NOT EXISTS models(id TEXT PRIMARY KEY, name TEXT NOT NULL, bytes INTEGER NOT NULL, source TEXT NOT NULL, installed INTEGER NOT NULL, context INTEGER NOT NULL DEFAULT 4096, architecture TEXT NOT NULL DEFAULT '', tested INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL, kind TEXT NOT NULL, hash TEXT NOT NULL, bytes INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS objects(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, rev INTEGER NOT NULL, modified INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS object_lookup ON objects(project,kind,modified);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id), chat TEXT, kind TEXT NOT NULL, title TEXT NOT NULL,
 status TEXT NOT NULL, priority INTEGER NOT NULL, created INTEGER NOT NULL, modified INTEGER NOT NULL, spec TEXT NOT NULL,
 result TEXT NOT NULL DEFAULT '{}', attempt INTEGER DEFAULT 0, parent TEXT);
CREATE INDEX IF NOT EXISTS job_queue ON jobs(status,priority,created);
CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, job TEXT NOT NULL REFERENCES jobs(id), status TEXT NOT NULL, at INTEGER NOT NULL, info TEXT NOT NULL);
-- Installation-only accounting. A plan backup carries its ceiling, not
-- executable jobs, reservations, attempt data or prior authorizations.
CREATE TABLE IF NOT EXISTS team_usage(
  job TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL CHECK(attempt BETWEEN 1 AND 3),
  reserved INTEGER NOT NULL CHECK(reserved BETWEEN 0 AND 100000),
  prompt INTEGER CHECK(prompt BETWEEN 1 AND 100000),
  input_tokens INTEGER CHECK(input_tokens BETWEEN 1 AND 100000000),
  output_tokens INTEGER CHECK(output_tokens BETWEEN 0 AND 100000000),
  CHECK((input_tokens IS NULL AND output_tokens IS NULL) OR
        (input_tokens IS NOT NULL AND output_tokens IS NOT NULL AND prompt IS NOT NULL AND reserved>0)),
  PRIMARY KEY(job,attempt)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS team_usage_jobs ON jobs(project,parent) WHERE kind='agent' AND parent IS NOT NULL;
-- A waiting job never reached inference. Release it even when an older
-- app marks its queued work interrupted during recovery.
CREATE TRIGGER IF NOT EXISTS release_team_reservation AFTER UPDATE OF status ON jobs
WHEN OLD.kind='agent' AND OLD.parent IS NOT NULL AND NEW.status NOT IN ('queued','starting','running')
BEGIN
  DELETE FROM team_usage WHERE job=OLD.id AND prompt IS NULL;
END;
-- Older launchers do not understand metered plans. Their generic Resume
-- command must not restart such an assignment without a fresh reservation.
CREATE TRIGGER IF NOT EXISTS require_team_reservation BEFORE UPDATE OF status ON jobs
WHEN NEW.status='queued' AND OLD.status<>'queued' AND OLD.kind='agent' AND OLD.parent IS NOT NULL
 AND json_type(OLD.spec,'$.teamBudget') IS NOT NULL
 AND NOT EXISTS (SELECT 1 FROM team_usage WHERE job=OLD.id AND attempt=OLD.attempt+1 AND prompt IS NULL AND reserved>0)
BEGIN
  SELECT RAISE(ABORT,'Aggiorna EDEN Carbon per riprendere la squadra.');
END;
CREATE TABLE IF NOT EXISTS transfers(id TEXT PRIMARY KEY, state TEXT NOT NULL, size INTEGER NOT NULL, done INTEGER NOT NULL, updated INTEGER NOT NULL, reason TEXT NOT NULL, meta TEXT NOT NULL);
-- The active secondary location is local to this database. Never included in ZIPs.
CREATE TABLE IF NOT EXISTS model_relocation(slot INTEGER PRIMARY KEY CHECK(slot=1), body TEXT NOT NULL CHECK(length(body)<=524288));
-- Installation-local grants. Never inferred from imported notes or restored from ZIPs.
CREATE TABLE IF NOT EXISTS daily_plans(
  project TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL CHECK(rev>0),enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  at TEXT NOT NULL, zone TEXT NOT NULL, next_run INTEGER,
  CHECK((enabled=0 AND next_run IS NULL) OR (enabled=1 AND next_run IS NOT NULL)));
CREATE INDEX IF NOT EXISTS scheduled_project ON daily_plans(next_run) WHERE enabled=1;
CREATE TABLE IF NOT EXISTS daily_results(
  project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  day TEXT NOT NULL, zone TEXT NOT NULL, created INTEGER NOT NULL, manual INTEGER NOT NULL,
  done INTEGER NOT NULL, failed INTEGER NOT NULL, stopped INTEGER NOT NULL,
  messages INTEGER NOT NULL, notes INTEGER NOT NULL, reports INTEGER NOT NULL, files INTEGER NOT NULL,
  PRIMARY KEY(project,day));
CREATE TRIGGER IF NOT EXISTS stop_daily AFTER UPDATE OF archived ON projects
WHEN NEW.archived<>0
BEGIN
  UPDATE daily_plans SET enabled=0,rev=rev+1,next_run=NULL WHERE project=NEW.id AND enabled=1;
END;
