//! Fetch the list in small pages. Only fetch the selected revision in full.
use super::*;

const BATCH: usize = 20;
const UNAVAILABLE: &str = "Versione non disponibile per questa nota";

pub(super) fn read(db: &Connection, p: &str, a: &Value) -> Result<Value> {
    let n = id(a, "id")?;
    let (current, kind): (i64, String) = db
        .query_row(
            "SELECT rev,kind FROM notes WHERE project=? AND id=?",
            [p, n],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .context(UNAVAILABLE)?;
    ensure!(a["rev"] == current, CONFLICT);
    if !a["version"].is_null() {
        let version = a["version"]
            .as_i64()
            .filter(|v| *v > 0 && *v < current)
            .context(UNAVAILABLE)?;
        let data = rows(
            db,
            "SELECT data data_json FROM versions WHERE id=? AND rev=?",
            params![n, version],
        )?
        .pop()
        .context(UNAVAILABLE)?;
        let v = &data["data"];
        ensure!(
            v["id"] == n && v["rev"] == version && v["kind"] == kind && v["content"].is_string(),
            UNAVAILABLE
        );
        fields(v)?;
        return Ok(json!({"id":n,"rev":version,"title":v["title"],"content":v["content"]}));
    }
    let before = if a["before"].is_null() {
        current
    } else {
        a["before"]
            .as_i64()
            .filter(|v| *v > 0 && *v <= current)
            .context(UNAVAILABLE)?
    };
    let mut items = rows(
        db,
        "SELECT rev,
          COALESCE(json_extract(data,'$.modified'),modified) AS modified,
          json_extract(data,'$.title') AS title,
          substr(json_extract(data,'$.content'),1,165) AS excerpt
        FROM versions WHERE id=? AND rev<? ORDER BY rev DESC LIMIT ?",
        params![n, before, BATCH as i64 + 1],
    )?;
    let more = items.len() > BATCH;
    items.truncate(BATCH);
    Ok(json!({"id":n,"rev":current,"more":more,"items":items}))
}
