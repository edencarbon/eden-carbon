//! A project may opt into one local count of the last complete calendar day.
//! No text, model, script, project object or file is used as an instruction.
//! Only the existing idle worker checks due times. Closing EDEN stops all work.
use crate::{Service, util::*};
use anyhow::{Context, Result, bail, ensure};
use chrono::{DateTime, Duration, NaiveDate, NaiveTime, TimeZone, Utc};
use chrono_tz::Tz;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use std::sync::atomic::Ordering::SeqCst;

#[cfg(test)]
mod tests;

const BAD: &str = "Verifica l’orario, il fuso e i permessi del riepilogo.";
const STALE: &str = "Il progetto o il riepilogo è cambiato. Riapri la finestra.";
const PAUSED: &str = "Riprendi la coda prima di iniziare";

struct Plan {
    rev: i64,
    enabled: bool,
    time: NaiveTime,
    zone: Tz,
    next: Option<i64>,
}

fn read_time(raw: &str) -> Result<NaiveTime> {
    let v = NaiveTime::parse_from_str(raw, "%H:%M").context(BAD)?;
    ensure!(v.format("%H:%M").to_string() == raw, BAD);
    Ok(v)
}

fn plan(db: &Connection, p: &str) -> Result<Plan> {
    let row = db
        .query_row(
            "SELECT rev,enabled,at,zone,next_run FROM daily_plans WHERE project=?",
            [p],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, bool>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<i64>>(4)?,
                ))
            },
        )
        .optional()?
        .unwrap_or((0, false, "08:00".to_owned(), "Europe/Rome".to_owned(), None));
    Ok(Plan {
        rev: row.0,
        enabled: row.1,
        time: read_time(&row.2)?,
        zone: row.3.parse().context(BAD)?,
        next: row.4,
    })
}

fn local_date(ms: i64, zone: Tz) -> Result<NaiveDate> {
    Ok(DateTime::<Utc>::from_timestamp_millis(ms)
        .context(BAD)?
        .with_timezone(&zone)
        .date_naive())
}

// Use the first occurrence of an autumn overlap and the first valid minute
// after a spring-forward gap. A calendar day may be 23 or 25 hours long.
fn instant(zone: Tz, day: NaiveDate, time: NaiveTime) -> Result<i64> {
    let local = day.and_time(time);
    for delta in 0..=180 {
        let candidate = local
            .checked_add_signed(Duration::minutes(delta))
            .context(BAD)?;
        if let Some(value) = zone.from_local_datetime(&candidate).earliest() {
            return Ok(value.timestamp_millis());
        }
    }
    bail!(BAD)
}
fn next(zone: Tz, at: NaiveTime, ms: i64) -> Result<i64> {
    let today = local_date(ms, zone)?;
    let first = instant(zone, today, at)?;
    if first > ms {
        return Ok(first);
    }
    instant(zone, today.succ_opt().context(BAD)?, at)
}

fn status(db: &Connection, p: &str, ms: i64) -> Result<Value> {
    let s = plan(db, p)?;
    let yesterday = local_date(ms, s.zone)?.pred_opt().context(BAD)?;
    let history=rows(db,
        "SELECT day,zone,created,json(CASE WHEN manual THEN 'true' ELSE 'false' END) AS manual_json,
         done,failed,stopped,messages,notes,reports,files FROM daily_results WHERE project=?
         ORDER BY day DESC LIMIT 30",[p])?;
    Ok(
        json!({"project":p,"enabled":s.enabled,"rev":s.rev,"time":s.time.format("%H:%M").to_string(),
        "zone":s.zone.name(),"next":s.next,"yesterday":yesterday.to_string(),"history":history}),
    )
}

fn summarize(
    db: &Connection,
    p: &str,
    zone: Tz,
    day: NaiveDate,
    ms: i64,
    manual: bool,
) -> Result<bool> {
    let key = day.to_string();
    if db.has_row(
        "SELECT 1 FROM daily_results WHERE project=? AND day=?",
        [p, key.as_str()],
    )? {
        return Ok(false);
    }
    let start = instant(zone, day, NaiveTime::MIN)?;
    let end = instant(zone, day.succ_opt().context(BAD)?, NaiveTime::MIN)?;
    ensure!(start < end && end <= ms, BAD);
    db.execute(
        "INSERT INTO daily_results(project,day,zone,created,manual,done,failed,stopped,messages,notes,reports,files)
         SELECT ?1,?4,?5,?6,?7,
            (SELECT count(*) FROM jobs WHERE project=?1 AND modified>=?2 AND modified<?3 AND status='done'),
            (SELECT count(*) FROM jobs WHERE project=?1 AND modified>=?2 AND modified<?3 AND status='error'),
            (SELECT count(*) FROM jobs WHERE project=?1 AND modified>=?2 AND modified<?3 AND status IN ('cancelled','interrupted')),
            (SELECT count(*) FROM chats c JOIN messages m ON m.chat=c.id WHERE c.project=?1 AND m.created>=?2 AND m.created<?3 AND m.role='user' AND m.status='done'),
            (SELECT count(*) FROM notes WHERE project=?1 AND modified>=?2 AND modified<?3 AND kind='note' AND excluded=0 AND archived=0),
            (SELECT count(*) FROM notes WHERE project=?1 AND modified>=?2 AND modified<?3 AND kind='report' AND excluded=0 AND archived=0),
            (SELECT count(*) FROM assets WHERE project=?1 AND created>=?2 AND created<?3)",
        params![p,start,end,key,zone.name(),ms,manual])?;
    db.execute(
        "DELETE FROM daily_results WHERE project=?1 AND day NOT IN (
        SELECT day FROM daily_results WHERE project=?1 ORDER BY day DESC LIMIT 30)",
        [p],
    )?;
    Ok(true)
}

fn request(db: &mut Connection, method: &str, a: &Value, ms: i64, paused: bool) -> Result<Value> {
    let p = id(a, "project")?;
    let tx = db.transaction()?;
    ensure_project(&tx, p)?;
    ensure!(setting(&tx, "project") == p, STALE);
    if method == "daily.read" {
        return status(&tx, p, ms);
    }
    let s = plan(&tx, p)?;
    ensure!(a["rev"].as_i64() == Some(s.rev), STALE);
    match method {
        "daily.configure" => {
            let enabled = a["enabled"].as_bool().context(BAD)?;
            let (time, zone, upcoming) = if enabled {
                ensure!(!paused, PAUSED);
                ensure!(a["consent"] == true, BAD);
                let time = read_time(string(a, "time"))?;
                let zone: Tz = string(a, "zone").parse().context(BAD)?;
                (time, zone, Some(next(zone, time, ms)?))
            } else {
                (s.time, s.zone, None)
            };
            tx.execute(
                "INSERT INTO daily_plans(project,rev,enabled,at,zone,next_run) VALUES(?,1,?,?,?,?)
              ON CONFLICT(project) DO UPDATE SET rev=rev+1,enabled=excluded.enabled,at=excluded.at,
              zone=excluded.zone,next_run=excluded.next_run",
                params![
                    p,
                    enabled,
                    time.format("%H:%M").to_string(),
                    zone.name(),
                    upcoming
                ],
            )?;
        }
        "daily.run" => {
            ensure!(!paused, PAUSED);
            ensure!(a["consent"] == true, BAD);
            let day = local_date(ms, s.zone)?.pred_opt().context(BAD)?;
            ensure!(a["day"] == day.to_string(), STALE);
            summarize(&tx, p, s.zone, day, ms, true)?;
        }
        _ => bail!(BAD),
    }
    let result = status(&tx, p, ms)?;
    tx.commit()?;
    Ok(result)
}

// Catch up only the most recent due run. Do not accumulate a backlog of
// snapshots for dates whose mutable source records may no longer be present.
fn tick(db: &mut Connection, ms: i64) -> Result<Vec<String>> {
    let tx = db.transaction()?;
    let due = rows(
        &tx,
        "SELECT d.project FROM daily_plans d JOIN projects p ON p.id=d.project
         WHERE d.enabled=1 AND p.archived=0 AND d.next_run<=? ORDER BY d.next_run LIMIT 8",
        [ms],
    )?;
    let mut created = Vec::new();
    for row in due {
        let p = string(&row, "project");
        let s = plan(&tx, p)?;
        let today = local_date(ms, s.zone)?;
        let scheduled = if instant(s.zone, today, s.time)? <= ms {
            today
        } else {
            today.pred_opt().context(BAD)?
        };
        let day = scheduled.pred_opt().context(BAD)?;
        if summarize(&tx, p, s.zone, day, ms, false)? {
            created.push(p.to_owned())
        }
        tx.execute(
            "UPDATE daily_plans SET next_run=? WHERE project=? AND enabled=1",
            params![next(s.zone, s.time, ms)?, p],
        )?;
    }
    tx.commit()?;
    Ok(created)
}

impl Service {
    pub(crate) fn daily_action(&self, method: &str, a: &Value) -> Result<Value> {
        let mut db = self.conn()?;
        let paused =
            self.paused.load(SeqCst) || self.emergency.load(SeqCst) || self.closing.load(SeqCst);
        request(&mut db, method, a, now(), paused)
    }
    pub(crate) fn daily_tick(&self) -> Result<()> {
        let created = {
            let mut db = self.conn()?;
            if self.paused.load(SeqCst) || self.emergency.load(SeqCst) || self.closing.load(SeqCst)
            {
                return Ok(());
            }
            tick(&mut db, now())?
        };
        for project in created {
            self.emit(json!({"kind":"daily","project":project}));
        }
        Ok(())
    }
}
