-- Derived, disposable vectors. No Markdown, search strings or chat messages
-- are copied. Source byte offsets always refer to a specific reviewed revision.
CREATE TABLE IF NOT EXISTS recall_vectors (
    note TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL,
    source TEXT NOT NULL,
    encoder TEXT NOT NULL,
    start INTEGER NOT NULL CHECK(start>=0),
    stop INTEGER NOT NULL CHECK(stop>start),
    expires INTEGER NOT NULL CHECK(expires>=0),
    embedding BLOB NOT NULL CHECK(length(embedding)=1536),
    PRIMARY KEY(note,start)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS recall_expiry ON recall_vectors(expires) WHERE expires>0;
CREATE TRIGGER IF NOT EXISTS recall_source_changed
AFTER UPDATE OF title,content,kind,rev,hash,project,archived,excluded ON notes
BEGIN
    DELETE FROM recall_vectors WHERE note=OLD.id;
END;
CREATE TRIGGER IF NOT EXISTS recall_project_archived
AFTER UPDATE OF archived ON projects WHEN NEW.archived<>0
BEGIN
    DELETE FROM recall_vectors WHERE note IN (SELECT id FROM notes WHERE project=OLD.id);
END;
DELETE FROM recall_vectors WHERE expires>0 AND expires<=CAST(unixepoch('subsec')*1000 AS INTEGER);
