//! The local journal is not part of project settings, exports or restored ZIPs.
//! A copied directory never becomes authoritative by its mere existence.
use super::*;

const LIMIT: usize = 1024;
const MAX_RECORD: usize = 524_288;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Phase {
    Copying,
    Active,
    Retained,
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Member {
    pub id: String,
    pub bytes: u64,
    pub source: Stamp,
    pub copy: Option<Stamp>,
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Group {
    pub id: String,
    pub owner: String,
    pub state: Phase,
    pub home: Stamp,
    pub parent: Stamp,
    pub folder: PathBuf,
    pub directory: Option<Stamp>,
    pub members: Vec<Member>,
}

fn valid_hex(text: &str, len: usize) -> bool {
    text.len() == len
        && text
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn valid_member(id: &str, bytes: u64) -> bool {
    valid_hex(id, 64) && (1024..=256 * 1024 * 1024 * 1024).contains(&bytes)
}

impl Group {
    pub(super) fn validate(&self) -> Result<()> {
        disk::syntax(&self.folder).context(LOCATION)?;
        ensure!(
            valid_hex(&self.id, 32)
                && valid_hex(&self.owner, 32)
                && self.folder.is_absolute()
                && self.folder.parent().and_then(Path::file_name).is_some()
                && self.folder.file_name().and_then(|v| v.to_str())
                    == Some(format!("EDEN-GGUF-{}", self.id).as_str())
                && (1..=LIMIT).contains(&self.members.len()),
            LOCATION
        );
        let complete = self.state != Phase::Copying;
        ensure!(complete == self.directory.is_some(), LOCATION);
        let mut identities = std::collections::HashSet::new();
        ensure!(
            identities.insert(self.home) && identities.insert(self.parent),
            LOCATION
        );
        if let Some(directory) = self.directory {
            ensure!(identities.insert(directory), LOCATION);
        }
        let mut previous = "";
        for file in &self.members {
            ensure!(
                file.id.as_str() > previous
                    && valid_member(&file.id, file.bytes)
                    && complete == file.copy.is_some()
                    && identities.insert(file.source)
                    && file.copy.is_none_or(|copy| identities.insert(copy)),
                LOCATION
            );
            previous = &file.id;
        }
        Ok(())
    }

    pub(super) fn bytes(&self) -> u64 {
        // At most 1024 weights of at most 256 GiB each. Both the total
        // and the double pass fit u64 and JS's exact integer range.
        self.members.iter().map(|m| m.bytes).sum()
    }

    pub(super) fn ids(&self) -> Vec<&str> {
        self.members.iter().map(|m| m.id.as_str()).collect()
    }

    pub(super) fn summary(&self) -> Value {
        json!({
            "id":self.id, "state":self.state, "folder":self.folder,
            "ids":self.ids(), "count":self.members.len(), "bytes":self.bytes()
        })
    }

    pub(super) fn active_file(&self, mid: &str) -> Option<&Member> {
        if self.state != Phase::Active {
            return None;
        }
        self.members.iter().find(|f| f.id.eq_ignore_ascii_case(mid))
    }

    pub(super) fn destination<'a>(&'a self, action: Action, home: &'a Path) -> &'a Path {
        match action {
            Action::Move => &self.folder,
            Action::Return => home,
        }
    }

    pub(super) fn marker(&self) -> String {
        hash(format!("EDEN Carbon GGUF 1\n{}\n{}", self.owner, self.id).as_bytes())
    }
}

pub(super) fn owner(db: &Connection) -> Result<String> {
    let owner: String = db
        .query_row(
            "SELECT json_extract(value,'$.id') FROM settings WHERE key='profile'",
            [],
            |row| row.get(0),
        )
        .context(LOCATION)?;
    ensure!(valid_hex(&owner, 32), LOCATION);
    Ok(owner)
}

pub(super) fn current(db: &Connection, project: &str) -> Result<()> {
    ensure!(
        valid_hex(project, 32)
            && db.has_row(
                "SELECT 1 FROM settings JOIN projects ON projects.id=json_extract(settings.value,'$')
                 WHERE settings.key='project' AND projects.id=? AND projects.archived=0",
                [project]
            )?,
        BAD
    );
    Ok(())
}

pub(super) fn load(db: &Connection) -> Result<Option<Group>> {
    let version: i64 = db
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .context(LOCATION)?;
    let raw: Option<String> = db
        .query_row(
            "SELECT CASE WHEN length(CAST(body AS BLOB)) <= 524288 THEN body END
         FROM model_relocation WHERE slot=1",
            [],
            |row| row.get(0),
        )
        .optional()
        .context(LOCATION)?;
    let group = raw
        .map(|raw| -> Result<Group> {
            let group: Group = serde_json::from_str(&raw).context(LOCATION)?;
            group.validate()?;
            ensure!(group.owner == owner(db)?, LOCATION);
            Ok(group)
        })
        .transpose()?;
    // A missing/torn pointer must never silently select the old copy.
    ensure!(
        (0..=2).contains(&version)
            && (version == 2) == group.as_ref().is_some_and(|g| g.state == Phase::Active),
        LOCATION
    );
    Ok(group)
}

pub(super) fn catalog(db: &Connection) -> Result<Vec<(String, u64)>> {
    let mut statement = db.prepare("SELECT id,bytes FROM models ORDER BY id LIMIT 1025")?;
    let mut rows = statement.query([])?;
    let mut weights = Vec::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let bytes = u64::try_from(row.get::<_, i64>(1)?).context(VERIFY)?;
        ensure!(valid_member(&id, bytes) && weights.len() < LIMIT, VERIFY);
        weights.push((id, bytes));
    }
    ensure!(!weights.is_empty(), NONE);
    Ok(weights)
}

pub(super) fn registered(db: &Connection, group: &Group) -> Result<()> {
    let mut query = db.prepare("SELECT bytes FROM models WHERE id=?")?;
    for member in &group.members {
        let found: Option<i64> = query.query_row([&member.id], |r| r.get(0)).optional()?;
        ensure!(found == Some(member.bytes as i64), VERIFY);
    }
    Ok(())
}

// Call with the transaction already in hand. A return permits additional
// weights installed after the move. Those never leave the default location.
pub(super) fn check(
    db: &Connection,
    group: &Group,
    action: Action,
    project: &str,
    started: bool,
) -> Result<()> {
    group.validate()?;
    current(db, project)?;
    ensure!(group.owner == owner(db)?, BAD);
    let saved = load(db)?;
    match action {
        Action::Move => {
            ensure!(group.state == Phase::Copying, BAD);
            if started {
                ensure!(saved.as_ref() == Some(group), BAD);
            } else {
                ensure!(saved.is_none(), PENDING);
            }
            ensure!(
                catalog(db)?
                    .iter()
                    .map(|(id, n)| (id, *n))
                    .eq(group.members.iter().map(|m| (&m.id, m.bytes))),
                BAD
            );
        }
        Action::Return => {
            ensure!(
                group.state == Phase::Active && saved.as_ref() == Some(group),
                BAD
            );
            registered(db, group)?;
        }
    }
    Ok(())
}

fn body(record: &Group) -> Result<String> {
    record.validate()?;
    let text = serde_json::to_string(record).context(LOCATION)?;
    ensure!(text.len() <= MAX_RECORD, LOCATION);
    Ok(text)
}

pub(super) fn begin(
    db: &mut Connection,
    group: &Group,
    action: Action,
    project: &str,
) -> Result<()> {
    let tx = db.transaction().context(WRITE)?;
    check(&tx, group, action, project, false)?;
    if action == Action::Move {
        tx.execute(
            "INSERT INTO model_relocation(slot,body) VALUES(1,?)",
            [body(group)?],
        )
        .context(WRITE)?;
    }
    tx.commit().context(WRITE)
}

pub(super) fn publish(
    db: &mut Connection,
    original: &Group,
    next: &Group,
    action: Action,
    project: &str,
    before_commit: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let tx = db.transaction().context(WRITE)?;
    check(&tx, original, action, project, true)?;
    let mut expected = original.clone();
    if action == Action::Move {
        expected.state = Phase::Active;
        expected.directory = next.directory;
        for (old, new) in expected.members.iter_mut().zip(&next.members) {
            old.copy = new.copy;
        }
    } else {
        expected.state = Phase::Retained;
    }
    ensure!(&expected == next, BAD);
    ensure!(
        tx.execute(
            "UPDATE model_relocation SET body=? WHERE slot=1",
            [body(next)?]
        )
        .context(WRITE)?
            == 1,
        WRITE
    );
    // Earlier applications only know the original paths. Have them refuse
    // this profile while relocated, without migrating unrelated profiles.
    let version: i64 = if next.state == Phase::Active { 2 } else { 1 };
    tx.pragma_update(None, "user_version", version)
        .context(WRITE)?;
    before_commit()?;
    tx.commit().context(LOCATION)
}

pub(super) fn dismiss(db: &mut Connection, project: &str, id: &str) -> Result<()> {
    let tx = db.transaction()?;
    current(&tx, project)?;
    let group = load(&tx)?.context(BAD)?;
    ensure!(group.id == id && group.state != Phase::Active, BAD);
    // Acknowledgement only. Do not visit, open or delete anything on disk.
    ensure!(
        tx.execute("DELETE FROM model_relocation WHERE slot=1", [])? == 1,
        BAD
    );
    tx.commit().context(WRITE)
}
