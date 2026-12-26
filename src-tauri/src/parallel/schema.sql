CREATE TABLE IF NOT EXISTS parallel_runs(
    id TEXT NOT NULL PRIMARY KEY,
    project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('running','done','failed','cancelled','interrupted')),
    model TEXT NOT NULL,
    goal TEXT NOT NULL,
    plan TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS parallel_recent ON parallel_runs(project,created DESC);
CREATE TABLE IF NOT EXISTS parallel_results(
    run TEXT NOT NULL REFERENCES parallel_runs(id) ON DELETE CASCADE,
    idx INTEGER NOT NULL CHECK(idx BETWEEN 0 AND 63),
    status TEXT NOT NULL CHECK(status IN ('queued','running','done','failed','cancelled','interrupted')),
    attempted INTEGER NOT NULL DEFAULT 0 CHECK(attempted IN (0,1)),
    text TEXT NOT NULL DEFAULT '',
    input INTEGER CHECK(input BETWEEN 0 AND 100000000),
    output INTEGER CHECK(output BETWEEN 0 AND 100000000),
    partial INTEGER NOT NULL DEFAULT 0 CHECK(partial IN (0,1)),
    PRIMARY KEY(run,idx)
) WITHOUT ROWID;
