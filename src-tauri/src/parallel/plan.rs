//! Each role sees only the reviewed goal, its role and its own explicit text.
use super::{Issue, Scope};
use crate::{
    connectors,
    util::{hash, string},
};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub(super) const MAX_AGENTS: usize = 64;

#[derive(Clone, Debug, Eq, PartialEq)]
pub(super) struct Target {
    pub model: String,
    pub generation: String,
    pub link: String,
    pub context: u64,
    pub parallel: u64,
    pub reasoning: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Agent {
    pub role: String,
    pub context: String,
    pub prompt: String,
    pub reserved: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Plan {
    pub project: String,
    pub model: String,
    pub context: u64,
    pub parallel: u64,
    pub reasoning: String,
    pub goal: String,
    pub agents: Vec<Agent>,
    pub limit: u64,
    pub budget: u64,
    pub concurrency: usize,
    pub reserved: u64,
}

fn number(a: &Value, k: &str, max: u64) -> Result<u64> {
    Ok(a[k]
        .as_u64()
        .filter(|n| (1..=max).contains(n))
        .ok_or(Issue::Plan)?)
}

fn field<'a>(a: &'a Value, k: &str, bytes: usize) -> Result<&'a str> {
    let v = a[k].as_str().ok_or(Issue::Plan)?;
    ensure!(
        v.len() <= bytes
            && (k == "context" || !v.trim().is_empty())
            && !v
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\r' | '\n' | '\t')),
        Issue::Plan
    );
    Ok(v)
}

pub(super) fn exact(a: &Value, keys: &[&str]) -> Result<()> {
    let o = a.as_object().ok_or(Issue::Plan)?;
    ensure!(
        o.len() == keys.len() && keys.iter().all(|k| o.contains_key(*k)),
        Issue::Plan
    );
    Ok(())
}

pub(super) fn prepare(
    scope: &Scope,
    a: &Value,
    target: &Target,
    ceiling: u64,
    starting: bool,
) -> Result<Plan> {
    let mut keys = vec![
        "project",
        "chat",
        "goal",
        "agents",
        "limit",
        "budget",
        "concurrency",
    ];
    if starting {
        keys.extend(["ticket", "consent"]);
    }
    exact(a, &keys)?;
    ensure!(
        string(a, "project") == scope.project && string(a, "chat") == scope.chat,
        Issue::Scope
    );
    let goal = field(a, "goal", 4000)?;
    let raw = a["agents"].as_array().ok_or(Issue::Plan)?;
    ensure!((1..=MAX_AGENTS).contains(&raw.len()), Issue::Plan);
    let concurrency = number(a, "concurrency", target.parallel.min(raw.len() as u64))? as usize;
    let limit = number(a, "limit", 4096)?;
    let budget = number(a, "budget", 100_000_000)?;
    ensure!(budget <= ceiling, Issue::Budget);
    let settings = json!({"limit":limit, "budget":budget, "context":target.context});
    let mut agents = Vec::with_capacity(raw.len());
    let mut reserved = 0;
    for member in raw {
        exact(member, &["role", "context"])?;
        let role = field(member, "role", 160)?;
        let context = field(member, "context", 8000)?;
        let prompt = format!("Role\n{role}\n\nGoal\n{goal}\n\nContext\n{context}");
        let amount = connectors::reserve("Basalt", &prompt, &settings, reserved)
            .map_err(|_| Issue::Budget)?;
        reserved += amount;
        agents.push(Agent {
            role: role.into(),
            context: context.into(),
            prompt,
            reserved: amount,
        });
    }
    Ok(Plan {
        project: scope.project.clone(),
        model: target.model.clone(),
        context: target.context,
        parallel: target.parallel,
        reasoning: target.reasoning.clone(),
        goal: goal.into(),
        agents,
        limit,
        budget,
        concurrency,
        reserved,
    })
}

impl Plan {
    pub(super) fn digest(&self) -> Result<String> {
        Ok(hash(&serde_json::to_vec(self)?))
    }

    pub(super) fn request(&self, index: usize) -> Value {
        json!({
            "model":self.model,
            "messages":[{"role":"user","content":self.agents[index].prompt}],
            "max_tokens":self.limit,"stream":false,"temperature":0.2,
            "reasoning_effort":self.reasoning
        })
    }
}
