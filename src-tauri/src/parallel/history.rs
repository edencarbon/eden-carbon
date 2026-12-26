//! Project-owned local history. Never part of the chat, project object export
//! or restartable jobs. Completed rows are immutable even on cancellation.
use super::{
    Issue,
    plan::{MAX_AGENTS, Plan},
};
use crate::util::{DbQuery, now};
use anyhow::{Result, ensure};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde_json::{Value, json};

pub(crate) fn init(db: &Connection) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    tx.execute_batch(include_str!("schema.sql"))?;
    tx.execute(
        "UPDATE parallel_results SET status='interrupted'
                WHERE status IN ('queued','running')
                  AND run IN (SELECT id FROM parallel_runs WHERE status='running')",
        [],
    )?;
    tx.execute(
        "UPDATE parallel_runs SET status='interrupted',updated=?
                WHERE status='running'",
        [now()],
    )?;
    tx.commit()?;
    Ok(())
}

pub(super) fn insert(db: &Connection, run: &str, plan: &Plan) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    ensure!(
        !tx.has_row(
            "SELECT 1 FROM parallel_runs WHERE status='running' LIMIT 1",
            []
        )?,
        Issue::Busy
    );
    let at = now();
    tx.execute(
        "INSERT INTO parallel_runs(id,project,created,updated,status,model,goal,plan)
                VALUES(?1,?2,?3,?3,'running',?4,?5,?6)",
        params![
            run,
            plan.project,
            at,
            plan.model,
            plan.goal,
            serde_json::to_string(plan)?
        ],
    )?;
    for idx in 0..plan.agents.len() {
        tx.execute(
            "INSERT INTO parallel_results(run,idx,status) VALUES(?,?,'queued')",
            params![run, idx as i64],
        )?;
    }
    tx.commit()?;
    Ok(())
}

fn touch(db: &Connection, p: &str, run: &str) -> Result<()> {
    ensure!(
        db.execute(
            "UPDATE parallel_runs SET updated=? WHERE id=? AND project=? AND status='running'",
            params![now(), run, p]
        )? == 1,
        Issue::Missing
    );
    Ok(())
}

pub(super) fn begin(db: &Connection, p: &str, run: &str, idx: usize) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    touch(&tx, p, run)?;
    ensure!(
        tx.execute(
            "UPDATE parallel_results SET status='running',attempted=1
                  WHERE run=? AND idx=? AND status='queued' AND attempted=0",
            params![run, idx as i64]
        )? == 1,
        Issue::Missing
    );
    tx.commit()?;
    Ok(())
}

#[derive(Default)]
pub(super) struct Outcome {
    pub text: String,
    pub input: Option<u64>,
    pub output: Option<u64>,
    pub partial: bool,
}

impl Outcome {
    pub fn exceeded(&self, reserved: u64, limit: u64) -> bool {
        self.output.is_some_and(|n| n > limit)
            || self
                .input
                .unwrap_or(0)
                .saturating_add(self.output.unwrap_or(0))
                > reserved
    }
}

pub(super) fn record(
    db: &Connection,
    p: &str,
    run: &str,
    idx: usize,
    answer: &Outcome,
) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    touch(&tx, p, run)?;
    let status = if answer.text.is_empty() {
        "failed"
    } else {
        "done"
    };
    ensure!(
        tx.execute(
            "UPDATE parallel_results SET status=?,text=?,input=?,output=?,partial=?
                WHERE run=? AND idx=? AND status='running' AND attempted=1",
            params![
                status,
                answer.text,
                answer.input.map(|n| n as i64),
                answer.output.map(|n| n as i64),
                answer.partial,
                run,
                idx as i64
            ]
        )? == 1,
        Issue::Missing
    );
    tx.execute("UPDATE parallel_runs SET status=CASE
                     WHEN EXISTS(SELECT 1 FROM parallel_results WHERE run=?1 AND status='failed')
                     THEN 'failed' ELSE 'done' END
                WHERE id=?1 AND status='running' AND NOT EXISTS(
                    SELECT 1 FROM parallel_results WHERE run=?1 AND status IN ('running','queued'))",
                [run])?;
    tx.commit()?;
    Ok(())
}

pub(super) fn finish(db: &Connection, p: &str, run: &str, state: &str) -> Result<()> {
    ensure!(
        matches!(state, "failed" | "cancelled" | "interrupted"),
        Issue::Local
    );
    let tx = db.unchecked_transaction()?;
    if tx.execute(
        "UPDATE parallel_runs SET status=?,updated=?
                   WHERE project=? AND id=? AND status='running'",
        params![state, now(), p, run],
    )? == 1
    {
        tx.execute(
            "UPDATE parallel_results SET status=?
                    WHERE run=? AND status IN ('queued','running')",
            params![state, run],
        )?;
    }
    tx.commit()?;
    Ok(())
}

const SUMMARY: &str = "SELECT r.id,r.created,r.updated,r.status,r.model,r.goal,
      (SELECT count(*) FROM parallel_results WHERE run=r.id),
      (SELECT count(*) FROM parallel_results WHERE run=r.id AND status='done'),
      (SELECT count(*) FROM parallel_results WHERE run=r.id AND status='failed')
     FROM parallel_runs r WHERE r.project=?1";

fn summary(row: &Row<'_>) -> rusqlite::Result<Value> {
    Ok(json!({
        "id":row.get::<_,String>(0)?,"created":row.get::<_,i64>(1)?,
        "updated":row.get::<_,i64>(2)?,"status":row.get::<_,String>(3)?,
        "model":row.get::<_,String>(4)?,"goal":row.get::<_,String>(5)?,
        "count":row.get::<_,i64>(6)?,"done":row.get::<_,i64>(7)?,"failed":row.get::<_,i64>(8)?
    }))
}

pub(super) fn list(db: &Connection, p: &str) -> Result<Vec<Value>> {
    let mut statement = db.prepare(&format!(
        "{SUMMARY} ORDER BY r.created DESC,r.rowid DESC LIMIT 30"
    ))?;
    Ok(statement
        .query_map([p], summary)?
        .collect::<rusqlite::Result<Vec<_>>>()?)
}

pub(super) fn read(db: &Connection, p: &str, run: &str) -> Result<Value> {
    let mut out = db
        .query_row(&format!("{SUMMARY} AND r.id=?2"), [p, run], summary)
        .optional()?
        .ok_or(Issue::Missing)?;
    let plan: String = db.query_row(
        "SELECT plan FROM parallel_runs WHERE id=? AND project=?",
        [run, p],
        |row| row.get(0),
    )?;
    let plan: Plan = serde_json::from_str(&plan)?;
    ensure!(
        plan.project == p && (1..=MAX_AGENTS).contains(&plan.agents.len()),
        Issue::Local
    );
    let mut statement = db.prepare(
        "SELECT idx,status,attempted,text,input,output,partial
                                    FROM parallel_results WHERE run=? ORDER BY idx",
    )?;
    let mut rows = statement.query([run])?;
    let mut results = Vec::with_capacity(plan.agents.len());
    let mut used = 0u64;
    let mut withheld = 0u64;
    while let Some(row) = rows.next()? {
        let idx = usize::try_from(row.get::<_, i64>(0)?)?;
        ensure!(
            idx == results.len() && idx < plan.agents.len(),
            Issue::Local
        );
        let input = row
            .get::<_, Option<i64>>(4)?
            .map(u64::try_from)
            .transpose()?;
        let output = row
            .get::<_, Option<i64>>(5)?
            .map(u64::try_from)
            .transpose()?;
        if row.get::<_, bool>(2)? {
            if let (Some(i), Some(o)) = (input, output) {
                used += i + o;
            } else {
                withheld += plan.agents[idx].reserved;
            }
        }
        results.push(
            json!({"status":row.get::<_,String>(1)?,"text":row.get::<_,String>(3)?,
                            "input":input,"output":output,"partial":row.get::<_,bool>(6)?}),
        );
    }
    ensure!(results.len() == plan.agents.len(), Issue::Local);
    out["plan"] = serde_json::to_value(plan)?;
    out["results"] = Value::Array(results);
    out["used"] = json!(used);
    out["withheld"] = json!(withheld);
    Ok(out)
}
