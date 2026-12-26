//! Decode a received reply without selecting a host or initiating a request.
use super::*;

impl Stream {
    pub(super) async fn read_reply(
        &mut self,
        mut res: reqwest::Response,
        info: &ConnectionInfo,
        began: Instant,
        permitted: &impl Fn() -> bool,
        delta: &mut impl FnMut(&str, &str) -> Result<()>,
    ) -> Result<()> {
        if info.port == 0 {
            credits::check(&mut res).await?;
            // A failed preflight or rejected HTTP request is not a token estimate.
            self.accepted_cloud = true;
            self.provider = info.engine.clone();
        }
        match res.status().as_u16() {
            200..=299 => (),
            301..=399 => bail!("Reindirizzamento rifiutato. Usa un servizio locale diretto"),
            401 | 403 => bail!("Accesso rifiutato. Verifica la chiave del server"),
            404 => bail!("Modello o percorso chat non disponibile"),
            429 => bail!("Servizio occupato. Riprova più tardi"),
            n => {
                bail!("Il server ha rifiutato la richiesta (HTTP {n}). Verifica modello e opzioni")
            }
        }
        ensure!(
            res.content_length().unwrap_or(0) <= CAP as u64,
            "Risposta troppo grande"
        );
        let json_response = res
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase()
            .contains("application/json");
        let mut pending = Vec::new();
        let mut count = 0usize;
        while let Some(bytes) = res
            .chunk()
            .await
            .context("Connessione interrotta durante la generazione")?
        {
            count += bytes.len();
            ensure!(count <= CAP, "Risposta troppo grande");
            ensure!(permitted(), "Operazione interrotta");
            pending.extend_from_slice(&bytes);
            if !json_response {
                let mut start = 0;
                for (n, &byte) in pending.iter().enumerate() {
                    if byte != b'\n' {
                        continue;
                    }
                    let line = std::str::from_utf8(&pending[start..n])
                        .context("Risposta non UTF-8")?
                        .trim();
                    start = n + 1;
                    if let Some(v) = line.strip_prefix("data:") {
                        self.accept(v.trim(), began, delta)?;
                        if self.finished {
                            break;
                        }
                    }
                }
                pending.drain(0..start);
            }
            if self.finished {
                break;
            }
        }
        if json_response {
            self.accept(
                std::str::from_utf8(&pending).context("Risposta non UTF-8")?,
                began,
                delta,
            )?;
            ensure!(
                !self.accepted_cloud || self.finished,
                "Risposta incompleta. Il servizio si è disconnesso"
            );
        } else {
            if !self.finished && !pending.is_empty() {
                if let Some(v) = std::str::from_utf8(&pending)?.trim().strip_prefix("data:") {
                    self.accept(v.trim(), began, delta)?;
                }
            }
            ensure!(
                self.finished || info.port != 0 && !self.finish.is_empty(),
                "Risposta incompleta. Il servizio si è disconnesso"
            );
        }
        ensure!(
            !self.text.trim().is_empty(),
            "Il servizio non ha restituito testo. Verifica alias, modalità e limite di risposta"
        );
        Ok(())
    }

    pub(super) fn account(
        self,
        info: &ConnectionInfo,
        began: Instant,
        reserve: u64,
        context: u64,
        outcome: Result<()>,
    ) -> Result<Generation> {
        let elapsed = began.elapsed().as_millis() as u64;
        if let Err(error) = outcome {
            if self.accepted_cloud {
                let metrics = self.metrics(info, elapsed, reserve, context, false);
                return Err(usage::interrupted(error, metrics));
            }
            return Err(error);
        }
        let metrics = self.metrics(info, elapsed, reserve, context, true);
        Ok(Generation {
            text: self.text,
            metrics,
        })
    }
}
