//! Cumulative local team accounting. Only the worker can convert a queue
//! reservation into an attempted inference. No prompt or output text here.
use super::*;

#[cfg(test)]
mod tests;

pub(crate) const SHORT: &str =
    "Budget di squadra insufficiente. Attendi gli altri lavori o aumenta il budget.";
const ITEM: &str =
    "Budget dell’incarico insufficiente. Controlla il limite del progetto e crea una copia.";
const INVALID: &str = "Impossibile verificare il budget della squadra.";

// Only an exact, pre-generation admission failure goes to paused.
// Model or storage errors keep their usual job states.
#[derive(Debug)]
pub(crate) struct Exhausted;
impl std::fmt::Display for Exhausted {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(SHORT)
    }
}
impl std::error::Error for Exhausted {}

#[derive(Default)]
struct Balance {
    input: u64,
    output: u64,
    reserved: u64,
    withheld: u64,
    // These private counters refer only to the job being retried.
    prior: u64,
    prompt: u64,
}

impl Balance {
    fn committed(&self) -> u64 {
        self.input + self.output + self.reserved + self.withheld
    }

    fn view(&self, cap: u64) -> Value {
        let used = self.input + self.output;
        let committed = self.committed();
        json!({
            "limit":cap, "input":self.input, "output":self.output, "used":used,
            "reserved":self.reserved, "withheld":self.withheld,
            "remaining":cap.saturating_sub(committed),
            "warning":committed >= (cap * 4).div_ceil(5)
        })
    }
}

// Read only integer receipts and states, independently of the 150-job UI
// window. Plan size, per-step attempts and schema checks bound the sums.
// SQLite values are signed. A single token count fits u32 under the schema
// constraints. Aggregate and compare in u64, rejecting out-of-range values.
fn read_count(row: &rusqlite::Row<'_>, column: usize) -> rusqlite::Result<u64> {
    row.get::<_, u32>(column).map(u64::from)
}

fn balance(db: &Connection, p: &str, team: &str, retry: Option<&str>) -> Result<Balance> {
    let mut statement = db.prepare(
        "SELECT u.job,u.attempt,u.reserved,u.prompt,u.input_tokens,u.output_tokens,j.status,j.attempt
         FROM jobs j JOIN team_usage u ON u.job=j.id
         WHERE j.project=?1 AND j.parent=?2 AND j.kind='agent'",
    )?;
    let mut rows = statement.query(params![p, team])?;
    let mut b = Balance::default();
    while let Some(row) = rows.next()? {
        let job: String = row.get(0)?;
        let attempt: u64 = read_count(row, 1)?;
        let ceiling: u64 = read_count(row, 2)?;
        let prompt: Option<u64> = row.get::<_, Option<u32>>(3)?.map(u64::from);
        let input: Option<u64> = row.get::<_, Option<u32>>(4)?.map(u64::from);
        let output: Option<u64> = row.get::<_, Option<u32>>(5)?.map(u64::from);
        let status: String = row.get(6)?;
        let current: u64 = read_count(row, 7)?;
        let live = (status == "running" && attempt == current)
            || (matches!(status.as_str(), "queued" | "starting") && attempt == current + 1);
        let debit = match (input, output) {
            (Some(i), Some(o)) => {
                b.input += i;
                b.output += o;
                // A model's template or cache may yield a receipt with a
                // different input count. Show the reported measurements,
                // but never release a disputed portion of the reservation.
                let measured = i + o;
                let debit = if prompt == Some(i) {
                    measured
                } else {
                    measured.max(ceiling)
                };
                b.withheld += debit - measured;
                debit
            }
            (None, None) if live => {
                b.reserved += ceiling;
                ceiling
            }
            (None, None) if prompt.is_some() => {
                // Inference might have run without a final receipt. Keep
                // its worst case separate from actual measured usage.
                b.withheld += ceiling;
                ceiling
            }
            _ => anyhow::bail!(INVALID),
        };
        if retry == Some(job.as_str()) {
            b.prior += debit;
            b.prompt = b.prompt.max(prompt.unwrap_or_default());
        }
    }
    Ok(b)
}

pub(super) fn summary(db: &Connection, p: &str, team: &str, cap: u64) -> Result<Value> {
    Ok(balance(db, p, team, None)?.view(cap))
}

pub(super) fn quote(
    db: &Connection,
    p: &str,
    team: &str,
    cap: u64,
    settings: &Value,
    retry: Option<&str>,
) -> Result<(Value, u64)> {
    store::validate_options(settings)?;
    let b = balance(db, p, team, retry)?;
    // The full output allowance plus at least one input token must fit
    // before queueing. Reuse an exact prior tokenization on manual retry.
    let minimum = b.prompt.max(1) + settings["limit"].as_u64().context(INVALID)?;
    let individual = settings["budget"]
        .as_u64()
        .context(INVALID)?
        .saturating_sub(b.prior);
    let context = settings["context"]
        .as_u64()
        .context(INVALID)?
        .saturating_sub(8);
    let available = cap.saturating_sub(b.committed());
    ensure!(minimum <= individual && minimum <= context, ITEM);
    ensure!(minimum <= available, SHORT);
    Ok((b.view(cap), available.min(individual).min(context)))
}

pub(super) fn reserve(db: &Connection, job: &str, attempt: u64, grant: u64) -> Result<()> {
    ensure!(grant > 0, INVALID);
    db.execute(
        "INSERT INTO team_usage(job,attempt,reserved) VALUES(?,?,?)",
        params![job, u32::try_from(attempt)?, u32::try_from(grant)?],
    )?;
    Ok(())
}

// The caller's queue transaction covers both this insert and the transition.
// Remote approvals and ordinary job controls must use the exact same check.
pub(crate) fn reserve_again(db: &Connection, p: &str, job: &str, state: &str) -> Result<()> {
    let row = db.query_row(
        "SELECT parent,attempt,json_extract(spec,'$.teamBudget'),json_extract(spec,'$.settings')
         FROM jobs WHERE project=?1 AND id=?2 AND kind='agent' AND parent IS NOT NULL
           AND status=?3 AND attempt<3
           AND chat IS NULL AND json_type(spec,'$.teamBudget') IS NOT NULL
           AND json_type(spec,'$.connection') IS NULL",
        params![p, job, state],
        |r| Ok((r.get::<_, String>(0)?,read_count(r,1)?,read_count(r,2)?,r.get::<_,String>(3)?)),
    ).optional()?;
    let Some((team, attempt, original, settings)) = row else {
        return Ok(());
    };
    let cap = current_limit(db, p, &team, original)?;
    let (_, grant) = quote(db, p, &team, cap, &parse(&settings), Some(job))?;
    reserve(db, job, attempt + 1, grant)
}

fn current_limit(db: &Connection, p: &str, team: &str, original: u64) -> Result<u64> {
    let cap: u64 = db
        .query_row(
            "SELECT json_extract(data,'$.teamBudget') FROM objects
         WHERE project=? AND id=? AND kind='delegation'",
            [p, team],
            |r| read_count(r, 0),
        )
        .context(INVALID)?;
    ensure!((original..=100_000_000).contains(&cap), INVALID);
    Ok(cap)
}

// Called after the real local tokenizer and individual checks, just before
// the request is sent. Persist the actual maximum first, so even a crash
// cannot turn a possibly started attempt back into free tokens.
pub(crate) fn admit(db: &mut Connection, p: &str, job: &str, prompt: u64, max: u64) -> Result<()> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let (team, original, attempt, grant): (String, u64, u64, u64) = tx
        .query_row(
            "SELECT j.parent,json_extract(j.spec,'$.teamBudget'),j.attempt,u.reserved
         FROM jobs j JOIN team_usage u ON u.job=j.id AND u.attempt=j.attempt
         WHERE j.id=?1 AND j.project=?2 AND j.kind='agent' AND j.status='running'
           AND json_extract(j.spec,'$.settings.limit')=?3 AND u.prompt IS NULL",
            params![job, p, u32::try_from(max)?],
            |r| {
                Ok((
                    r.get(0)?,
                    read_count(r, 1)?,
                    read_count(r, 2)?,
                    read_count(r, 3)?,
                ))
            },
        )
        .context(INVALID)?;
    let cap = current_limit(&tx, p, &team, original)?;
    let b = balance(&tx, p, &team, None)?;
    let other = b.committed().checked_sub(grant).context(INVALID)?;
    let required = prompt.checked_add(max).context(INVALID)?;
    let fits = required <= grant && required <= cap.saturating_sub(other);
    let hold = if fits { required } else { 0 };
    ensure!(tx.execute(
        "UPDATE team_usage SET reserved=?1,prompt=?2 WHERE job=?3 AND attempt=?4 AND prompt IS NULL",
        params![u32::try_from(hold)?, u32::try_from(prompt)?, job, u32::try_from(attempt)?],
    )? == 1, INVALID);
    tx.commit()?;
    if !fits {
        // A denied preflight spent nothing. Retain the exact input length
        // to reject repeated short retries before another worker claim.
        return Err(Exhausted.into());
    }
    Ok(())
}

// Reconcile even if stop won the final race with a complete response. A
// missing or inconsistent receipt never silently frees a dispatched hold.
pub(crate) fn settle(db: &Connection, job: &str, spec: &Value, m: &Value) -> Result<()> {
    if m["estimated"] != false || m["model"] != spec["settings"]["model"] {
        return Ok(());
    }
    let (Some(input), Some(output), Some(total)) = (
        m["prompt"].as_u64(),
        m["output"].as_u64(),
        m["total"].as_u64(),
    ) else {
        return Ok(());
    };
    if input == 0 || total > 100_000_000 || input.checked_add(output) != Some(total) {
        return Ok(());
    }
    ensure!(
        db.execute(
            "UPDATE team_usage SET input_tokens=?1,output_tokens=?2
         WHERE job=?3 AND attempt=(SELECT attempt FROM jobs WHERE id=?3 AND status='running')
           AND prompt IS NOT NULL AND reserved>0 AND input_tokens IS NULL",
            params![u32::try_from(input)?, u32::try_from(output)?, job],
        )? == 1,
        INVALID
    );
    Ok(())
}
