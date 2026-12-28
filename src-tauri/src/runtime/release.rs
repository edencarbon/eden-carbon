//! A manual release is conditional on the instance displayed in the UI.
//! Never look up or open a process using a caller-supplied PID.
use crate::Service;
use anyhow::{Context, Result, anyhow, bail, ensure};
use serde_json::Value;
use std::os::windows::io::AsRawHandle;
use windows_sys::Win32::{Foundation::WAIT_OBJECT_0, System::Threading::WaitForSingleObject};

const BUSY: &str = "Interrompi prima la generazione";
const CHANGED: &str = "Il modello caricato è cambiato. Aggiorna e riprova.";
const STOP: &str = "Impossibile confermare l’arresto del modello. Riprova.";

fn target(args: &Value) -> Result<Option<(&str, &str)>> {
    let fields = args.as_object().context(CHANGED)?;
    // Older clients sent only the current navigation scope. Never interpret
    // a partial, malformed or misspelled identity as an untargeted request.
    ensure!(
        fields
            .keys()
            .all(|k| matches!(k.as_str(), "project" | "chat" | "model" | "generation")),
        CHANGED
    );
    match (fields.get("model"), fields.get("generation")) {
        (None, None) => Ok(None),
        (Some(Value::String(model)), Some(Value::String(generation)))
            if model.len() == 64
                && generation.len() == 32
                && model
                    .bytes()
                    .chain(generation.bytes())
                    .all(|b| b.is_ascii_hexdigit()) =>
        {
            Ok(Some((model, generation)))
        }
        _ => bail!(CHANGED),
    }
}

impl Service {
    pub(crate) fn release_engine(&self, args: &Value) -> Result<Value> {
        let expected = target(args)?;
        // The worker registers before inference and stays active between
        // stages. Don't release a resident even during a gap in lane use.
        let _lane = self.runtime.lane.try_lock().map_err(|_| anyhow!(BUSY))?;
        let active = self.active.try_lock().map_err(|_| anyhow!(BUSY))?;
        ensure!(active.is_none(), BUSY);
        let mut slot = self.runtime.child.lock().unwrap();
        if let Some((model, generation)) = expected {
            ensure!(
                slot.as_ref()
                    .is_some_and(|r| r.model == model && r.generation == generation),
                CHANGED
            );
        }
        let Some(server) = slot.as_mut() else {
            return Ok(Value::Null);
        };
        let child = &mut server.child;
        if child.try_wait().context(STOP)?.is_none() && child.kill().is_err() {
            // A natural exit may race the termination request.
            ensure!(child.try_wait().context(STOP)?.is_some(), STOP);
        }
        drop(active);
        // SAFETY: the slot guard owns the same Child throughout this bounded
        // wait. Keep it registered if Windows cannot confirm process exit.
        let result = unsafe { WaitForSingleObject(child.as_raw_handle(), 5000) };
        ensure!(result == WAIT_OBJECT_0, STOP);
        let stopped = slot.take();
        drop(slot);
        drop(stopped);
        Ok(Value::Null)
    }
}

#[test]
fn release_never_downgrades_a_bad_identity_to_an_unconditional_stop() {
    use serde_json::json;
    let model = "f".repeat(64);
    let generation = "1".repeat(32);
    assert_eq!(target(&json!({})).unwrap(), None);
    assert_eq!(target(&json!({"project":"a","chat":"b"})).unwrap(), None);
    assert_eq!(
        target(&json!({"model":model,"generation":generation})).unwrap(),
        Some((model.as_str(), generation.as_str()))
    );
    for bad in [
        Value::Null,
        json!({"model":model}),
        json!({"generation":generation}),
        json!({"model":null,"generation":null}),
        json!({"model":model,"generation":"0".repeat(31)}),
        json!({"model":"z".repeat(64),"generation":generation}),
        json!({"pid":1}),
        json!({"model":model,"generation":generation,"pid":1}),
        json!({"target":{"model":model,"generation":generation}}),
    ] {
        assert!(target(&bad).is_err());
    }
}
