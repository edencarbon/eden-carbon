//! Volatile evidence for this launcher session. No historical timestamp grants access.
use super::{capabilities::Trial, routes};
use crate::util::new_id;
use anyhow::{Result, bail, ensure};
use serde_json::{Value, json};

#[derive(Default, Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    #[default]
    Idle,
    Starting,
    Open,
    Lost,
    Stopping,
    Unconfirmed,
    Forced,
}

#[derive(Default, Debug)]
pub(super) struct Session {
    owner: Option<String>,
    phase: Phase,
    agent: bool,
    resume_ticket: String,
    route: Option<Vec<String>>,
    models: bool,
    probe: bool,
    pub(super) trial: Trial,
}

#[derive(Debug)]
pub(super) enum Check {
    Agent,
    Apply(Vec<String>),
    Models(Vec<String>),
    Probe,
}

impl Session {
    pub fn owner(&self) -> Option<&str> {
        self.owner.as_deref()
    }

    pub fn active(&self, id: &str) -> bool {
        self.phase == Phase::Open && self.owner() == Some(id)
    }

    pub(super) fn verified(&self, id: &str, saved: &[String]) -> bool {
        self.active(id) && self.models && self.route.as_deref() == Some(saved)
    }

    pub(super) fn set_managed(&mut self, id: &str, route: Vec<String>) -> Result<()> {
        ensure!(self.active(id), "Sessione NOCA non disponibile.");
        self.route = Some(route);
        self.models = true;
        self.probe = false;
        self.trial = Trial::default();
        Ok(())
    }

    pub(super) fn managed_probe(&mut self, id: &str, route: &[String]) -> Result<()> {
        ensure!(
            self.verified(id, route) && self.agent,
            "Verifica l’agente in questa sessione."
        );
        self.probe = false;
        Ok(())
    }

    pub fn claim(&mut self, id: &str) -> Result<()> {
        ensure!(
            self.owner.is_none(),
            "Ferma la sessione NOCA prima di riavviare."
        );
        *self = Self {
            owner: Some(id.to_owned()),
            phase: Phase::Starting,
            ..Self::default()
        };
        Ok(())
    }

    pub fn opened(&mut self, id: &str) -> Result<()> {
        ensure!(
            self.owner() == Some(id) && self.phase == Phase::Starting,
            "Sessione NOCA non disponibile."
        );
        self.phase = Phase::Open;
        self.agent = false;
        self.resume_ticket = new_id();
        Ok(())
    }

    // Installation history can offer a button, never enable a probe. A new
    // session or a failed attempt invalidates the previous confirmation.
    pub(super) fn resume_offer(&self, id: &str, owned: bool, record: &Value) -> Option<&str> {
        (owned
            && self.active(id)
            && !self.agent
            && !self.resume_ticket.is_empty()
            && record["agent"].as_i64().is_some_and(|t| t > 0))
        .then_some(self.resume_ticket.as_str())
    }

    pub(super) fn begin_resume(
        &mut self,
        id: &str,
        owned: bool,
        record: &Value,
        ticket: &str,
    ) -> Result<()> {
        ensure!(
            self.resume_offer(id, owned, record) == Some(ticket),
            "Aggiorna lo stato di NOCA prima di riprovare."
        );
        self.resume_ticket = new_id();
        self.probe = false;
        Ok(())
    }

    fn clear_checks(&mut self) {
        self.agent = false;
        self.resume_ticket.clear();
        self.route = None;
        self.models = false;
        self.probe = false;
        self.trial = Trial::default();
    }

    pub fn observe(&mut self, keeper_alive: bool) {
        if self.phase == Phase::Open && !keeper_alive {
            self.phase = Phase::Lost;
            self.clear_checks();
        }
    }

    pub fn begin_stop(&mut self) -> Option<(String, bool, bool)> {
        let id = self.owner.clone()?;
        let suspend = self.phase == Phase::Open;
        let agent = self.agent;
        self.phase = Phase::Stopping;
        self.clear_checks();
        Some((id, suspend, agent))
    }

    pub fn stopped(&mut self, terminated: bool, clean: bool) {
        if terminated {
            self.owner = None;
            self.phase = if clean { Phase::Idle } else { Phase::Forced };
        } else {
            // Keep the original identity so only this distribution can be retried.
            self.phase = Phase::Unconfirmed;
        }
    }

    pub fn view(&self, registered_id: Option<&str>) -> Value {
        let phase = if self.owner.is_some() && self.owner() != registered_id {
            Phase::Unconfirmed
        } else {
            self.phase
        };
        let open = phase == Phase::Open;
        let name = match phase {
            Phase::Idle => "idle",
            Phase::Starting => "starting",
            Phase::Open => "open",
            Phase::Lost => "lost",
            Phase::Stopping => "stopping",
            Phase::Unconfirmed => "unconfirmed",
            Phase::Forced => "forced",
        };
        json!({
            "phase":name,
            "agent":open && self.agent,
            "routes":open && self.route.is_some(),
            "models":open && self.models,
            "probe":open && self.probe,
        })
    }

    pub fn prepare(
        &mut self,
        id: &str,
        method: &str,
        args: &Value,
        stored: &Value,
    ) -> Result<Check> {
        ensure!(self.active(id), "Avvia prima NOCA");
        match method {
            "noca.agent" => {
                ensure!(
                    args["imageConsent"] == true,
                    "Conferma il download separato dell’immagine"
                );
                self.agent = false;
                self.probe = false;
                Ok(Check::Agent)
            }
            "noca.routes" => {
                let next = routes(args)?;
                // Provider and aliases can change before the operator reports failure.
                self.route = None;
                self.probe = false;
                self.models = false;
                self.trial = Trial::default();
                Ok(Check::Apply(next))
            }
            "noca.models" | "noca.probe" => {
                let saved = routes(stored)?;
                ensure!(
                    self.route.as_ref() == Some(&saved),
                    "Salva e avvia il router per questa sessione."
                );
                // The original probe API takes no route fields. When the caller
                // supplies any, require the entire reviewed route to match.
                if method == "noca.models"
                    || ["port", "planning", "general"]
                        .iter()
                        .any(|k| args.get(*k).is_some())
                {
                    ensure!(
                        routes(args)? == saved,
                        "Salva prima la configurazione dei modelli"
                    );
                }
                if method == "noca.probe" {
                    ensure!(self.agent, "Verifica l’agente in questa sessione.");
                    self.probe = false;
                    Ok(Check::Probe)
                } else {
                    self.models = false;
                    self.trial = Trial::default();
                    Ok(Check::Models(saved))
                }
            }
            _ => bail!("Operazione non disponibile"),
        }
    }

    pub fn success(&mut self, id: &str, check: Check) -> Result<()> {
        ensure!(self.active(id), "Sessione NOCA non disponibile.");
        match check {
            Check::Agent => self.agent = true,
            Check::Apply(args) => self.route = Some(args),
            Check::Models(_) => self.models = true,
            Check::Probe => self.probe = true,
        }
        Ok(())
    }
}

/// Preserve user-entered settings and historical route checks, but only
/// recognize gateway and agent installation from an identity-bound receipt.
pub(super) fn with_receipt(mut settings: Value, receipt: &Value) -> Value {
    if !settings.is_object() {
        settings = json!({});
    }
    for key in ["gateway", "agent"] {
        if let Some(time) = receipt[key].as_i64() {
            settings[key] = json!(time);
        } else if let Some(fields) = settings.as_object_mut() {
            fields.remove(key);
        }
    }
    settings
}

#[cfg(test)]
mod tests;
