use crate::util::*;
use anyhow::{Context, Result, ensure};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

const INVALID: &str = "Piano della squadra non valido";

#[derive(Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub(super) struct Step {
    pub id: String,
    pub parent: String,
    pub agent: String,
    pub task: String,
    pub priority: i64,
    pub needs: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Plan {
    version: u8,
    #[serde(default, rename = "teamBudget")]
    pub team_budget: Option<u64>,
    pub goal: String,
    pub steps: Vec<Step>,
}

fn key(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| b.is_ascii_hexdigit()) && s == s.to_ascii_lowercase()
}

fn text(s: &str) -> bool {
    !s.trim().is_empty() && !s.contains('\0')
}

impl Plan {
    pub fn from(value: &Value) -> Result<Self> {
        ensure!(
            value.to_string().len() <= 512_000,
            "Piano della squadra troppo grande"
        );
        let plan: Plan = serde_json::from_value(value.clone()).context(INVALID)?;
        ensure!(
            value.get("teamBudget").is_none()
                || plan
                    .team_budget
                    .is_some_and(|n| (1..=100_000_000).contains(&n)),
            "Budget di squadra non valido."
        );
        ensure!(
            plan.version == 1
                && text(&plan.goal)
                && plan.goal.len() <= 32_000
                && plan.steps.iter().filter(|s| s.parent.is_empty()).count() == 1,
            INVALID
        );
        for step in &plan.steps {
            ensure!(
                key(&step.id)
                    && text(&step.task)
                    && step.task.len() <= 12_000
                    && (key(&step.agent)
                        || matches!(
                            step.agent.as_str(),
                            "A01" | "A02" | "A03" | "A04" | "A05" | "A06"
                        ))
                    && matches!(step.priority, 3 | 5 | 8),
                INVALID
            );
        }
        plan.check_graph(true)?;
        plan.check_graph(false)?;
        Ok(plan)
    }

    // Independent topological passes. Never recurse into an imported plan.
    fn check_graph(&self, hierarchy: bool) -> Result<()> {
        let index: HashMap<_, _> = self
            .steps
            .iter()
            .enumerate()
            .map(|(i, s)| (&s.id, i))
            .collect();
        ensure!(index.len() == self.steps.len(), INVALID);
        let mut edges = vec![vec![]; index.len()];
        let mut counts = vec![0usize; index.len()];
        let mut ready = vec![];
        for (i, step) in self.steps.iter().enumerate() {
            let before = if !hierarchy {
                step.needs.as_slice()
            } else if step.parent.is_empty() {
                &[]
            } else {
                std::slice::from_ref(&step.parent)
            };
            let mut seen = HashSet::new();
            for id in before {
                let prev = *index.get(id).context(INVALID)?;
                ensure!(seen.insert(prev), INVALID);
                edges[prev].push(i);
                counts[i] += 1;
            }
            if counts[i] == 0 {
                ready.push(i);
            }
        }
        let mut visited = 0;
        while let Some(i) = ready.pop() {
            visited += 1;
            for &next in &edges[i] {
                counts[next] -= 1;
                if counts[next] == 0 {
                    ready.push(next);
                }
            }
        }
        ensure!(visited == index.len(), "La squadra contiene un ciclo");
        Ok(())
    }
}

pub(crate) fn validate(data: &Value) -> Result<()> {
    Plan::from(data).map(|_| ())
}

// Called by object.save inside its own write transaction. The canonical
// record of work is in jobs, never in a user-editable plan or backup.
pub(crate) fn check_save(db: &Connection, p: &str, team: &str, data: &Value) -> Result<()> {
    let plan = Plan::from(data)?;
    let recorded = rows(
        db,
        "SELECT json_extract(spec,'$.step') step FROM jobs WHERE project=? AND parent=? AND kind='agent'",
        [p, team],
    )?;
    if recorded.is_empty() {
        return Ok(());
    }
    let previous: String = db.query_row(
        "SELECT data FROM objects WHERE project=? AND id=? AND kind='delegation'",
        [p, team],
        |r| r.get(0),
    )?;
    let old = Plan::from(&parse(&previous))?;
    // Attaching a ceiling halfway through an unmetered plan would omit
    // earlier attempts. Never lower or discard an active reservation.
    ensure!(
        match (old.team_budget, plan.team_budget) {
            (None, None) => true,
            (Some(before), Some(after)) => after >= before,
            _ => false,
        },
        "Per cambiare il tipo di budget o ridurlo, crea una copia della squadra."
    );
    let locked: HashSet<_> = recorded.iter().map(|row| string(row, "step")).collect();
    let after: HashMap<_, _> = plan.steps.iter().map(|s| (s.id.as_str(), s)).collect();
    ensure!(
        plan.goal == old.goal
            && old
                .steps
                .iter()
                .filter(|s| locked.contains(s.id.as_str()))
                .all(|s| after.get(s.id.as_str()).copied() == Some(s)),
        "Lavoro già assegnato. Salva il piano come copia"
    );
    Ok(())
}
