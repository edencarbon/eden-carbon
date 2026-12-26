//! Short-lived grants are bound to one exact project, graph, prompt, source
//! revisions and effective configuration. No model input survives in the grant.
use super::*;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub(super) const EXPIRED: &str =
    "La conferma del flusso è scaduta o i dati sono cambiati. Rivedi l’avvio.";
pub(super) const SECONDS: u64 = 300;

struct Grant {
    ticket: String,
    project: String,
    fingerprint: String,
    expires: Instant,
}

#[derive(Default)]
pub(crate) struct Review(Mutex<Option<Grant>>);

impl Review {
    pub(crate) fn revoke(&self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    }
    pub(super) fn discard(&self, p: &str, ticket: &str) -> bool {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if slot
            .as_ref()
            .is_some_and(|g| g.project == p && g.ticket == ticket)
        {
            slot.take();
            return true;
        }
        false
    }
    pub(super) fn prepare(&self, p: &str, fingerprint: String) -> Result<String> {
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(EXPIRED))?;
        let ticket = new_id();
        *slot = Some(Grant {
            ticket: ticket.clone(),
            project: p.to_owned(),
            fingerprint,
            expires: Instant::now() + Duration::from_secs(SECONDS),
        });
        Ok(ticket)
    }
    pub(super) fn consume(&self, p: &str, ticket: &str, fingerprint: &str) -> Result<()> {
        let mut slot = self.0.lock().map_err(|_| anyhow::anyhow!(EXPIRED))?;
        ensure!(
            slot.as_ref()
                .is_some_and(|g| g.project == p && g.ticket == ticket),
            EXPIRED
        );
        let grant = slot.take().context(EXPIRED)?;
        ensure!(
            grant.expires > Instant::now() && grant.fingerprint == fingerprint,
            EXPIRED
        );
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_once_expiry_and_revocation() -> Result<()> {
        let slot = Review::default();
        let k = slot.prepare("one", "x".into())?;
        assert!(!slot.discard("two", &k));
        assert!(slot.consume("two", &k, "x").is_err());
        assert!(slot.consume("one", &k, "y").is_err());
        assert!(slot.consume("one", &k, "x").is_err());
        let next = slot.prepare("one", "x".into())?;
        slot.consume("one", &next, "x")?;
        assert!(slot.consume("one", &next, "x").is_err());
        let old = slot.prepare("one", "x".into())?;
        let new = slot.prepare("one", "x".into())?;
        assert!(!slot.discard("one", &old));
        slot.0.lock().unwrap().as_mut().unwrap().expires = Instant::now();
        assert!(slot.consume("one", &new, "x").is_err());
        let last = slot.prepare("one", "x".into())?;
        slot.revoke();
        assert!(slot.consume("one", &last, "x").is_err());
        Ok(())
    }
}
