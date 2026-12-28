//! Validate the new server before the inference lane is released. Scope
//! cleanup to that generation even if the child has already been detached.
use super::{Endpoint, Runtime, memory};
use anyhow::{Context, Result, bail, ensure};
use serde_json::Value;
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

pub(super) fn finish<T>(
    slot: &Mutex<Option<T>>,
    matches: impl FnOnce(&T) -> bool,
    check: impl FnOnce() -> Result<()>,
) -> Result<()> {
    check().inspect_err(|_| {
        let retired = slot.lock().unwrap().take_if(|item| matches(item));
        // Release the slot before closing the Windows job or waiting on it.
        drop(retired);
    })
}

impl Runtime {
    pub(super) fn wait_until_ready(
        &self,
        endpoint: &Endpoint,
        generation: &str,
        running: &dyn Fn() -> bool,
    ) -> Result<()> {
        let alive = || -> Result<()> {
            let mut slot = self.child.lock().unwrap();
            let resident = slot
                .as_mut()
                .filter(|r| r.generation == generation)
                .context("Motore arrestato")?;
            if let Some(code) = resident.child.try_wait()? {
                if code.code() == Some(0xc0000135u32 as i32) {
                    bail!("Manca il runtime Visual C++ x64. Apri Componenti")
                }
                bail!(
                    "Caricamento fallito. Verifica compatibilità del GGUF, memoria e runtime in Componenti"
                );
            }
            Ok(())
        };
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(150) {
            memory::admit_reuse()?;
            ensure!(running(), "Caricamento interrotto");
            alive()?;
            if let Ok(res) = endpoint
                .client
                .get(format!("{}/v1/models", endpoint.url))
                .timeout(Duration::from_millis(650))
                .bearer_auth(&endpoint.key)
                .send()
            {
                if res.status().is_success() {
                    let info: Value = res.json().context("Caricamento interrotto")?;
                    if info["data"][0]["id"] == "eden" {
                        alive()?;
                        ensure!(running(), "Caricamento interrotto");
                        return Ok(());
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(85));
        }
        bail!("Tempo di caricamento superato. Prova un modello più piccolo")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn failed_health_responses_release_only_the_new_resident() {
        for child in [None, Some("launch"), Some("replacement")] {
            let slot = Mutex::new(child);
            let result = finish(
                &slot,
                |generation| *generation == "launch",
                || {
                    let _: Value = serde_json::from_slice(br#"{"data":["#)?;
                    Ok(())
                },
            );
            assert!(result.is_err());
            assert_eq!(*slot.lock().unwrap(), child.filter(|g| *g != "launch"));
        }
    }

    #[test]
    fn cancelled_probe_releases_a_child_after_the_probe_lock_drops() {
        let slot = Mutex::new(Some(7));
        let result = finish(
            &slot,
            |id| *id == 7,
            || {
                let _slot = slot.lock().unwrap();
                bail!("cancelled")
            },
        );
        assert!(result.is_err());
        assert!(slot.try_lock().unwrap().is_none());
    }

    #[test]
    fn successful_probe_keeps_the_verified_resident() -> Result<()> {
        let slot = Mutex::new(Some(7));
        finish(&slot, |_| true, || Ok(()))?;
        assert_eq!(*slot.lock().unwrap(), Some(7));
        Ok(())
    }
}
