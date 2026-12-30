//! Decode a received reply without selecting a host or initiating a request.
use super::*;

impl Stream<'_> {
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
        if self.text.trim().is_empty() {
            return Err(self.thinking.empty_reply(
                began.elapsed().as_millis() as u64,
                self.turn.finish(&self.finish),
                "Il servizio non ha restituito testo. Verifica alias, modalità e limite di risposta",
            ));
        }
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
            let only = error.is::<crate::jobs::stream::ThinkingOnly>();
            if self.accepted_cloud || only {
                let metrics = self.metrics(info, elapsed, reserve, context, only);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn thinking_only_distinguishes_a_clean_limit_from_disconnect_or_tools() -> Result<()> {
        let info = ConnectionInfo::new(&json!({"engine":"Basalt","model":"fixture","port":8000}))?;
        let rt = tokio::runtime::Builder::new_current_thread().build()?;
        for (finish, only) in [
            ("length", true),
            ("stop", true),
            ("", false),
            ("tool_calls", false),
        ] {
            let mut sse =
                String::from("data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"x\"}}]}\n\n");
            if !finish.is_empty() {
                let last = json!({"choices":[{"delta":{},"finish_reason":finish}],
                    "usage":{"prompt_tokens":12,"completion_tokens":3,
                    "completion_tokens_details":{"reasoning_tokens":3}}});
                sse.push_str(&format!("data: {last}\n\ndata: [DONE]\n\n"));
            }
            let response = tauri::http::Response::builder()
                .header("content-type", "text/event-stream")
                .body(reqwest::Body::from(sse))?;
            let mut out = Stream::default();
            let start = Instant::now();
            let result = rt.block_on(out.read_reply(
                response.into(),
                &info,
                start,
                &|| true,
                &mut |_, _| unreachable!(),
            ));
            let reply = out
                .account(&info, start, 32, 1024, result)
                .map(|_| Value::Null);
            let err = reply.as_ref().unwrap_err();
            assert_eq!(err.is::<crate::jobs::stream::ThinkingOnly>(), only);
            if only {
                let metrics = interrupted_metrics(&reply).unwrap();
                assert_eq!(metrics["finish"], finish);
                assert_eq!(metrics["reasoning"], 3);
                assert!(metrics["ttft"].is_null());
            }
        }
        Ok(())
    }

    #[test]
    fn basalt_metrics_mark_only_managed_links() -> Result<()> {
        let out = Stream::default();
        let manual =
            ConnectionInfo::new(&json!({"engine":"Basalt","model":"fixture","port":8000}))?;
        assert!(
            out.metrics(&manual, 300, 40, 1024, true)
                .get("managed")
                .is_none()
        );
        let dir = tempfile::tempdir()?;
        let service = super::super::tests::isolated(&dir)?;
        let state = service.snapshot()?;
        let p = string(&state, "project");
        let fixture = crate::managed::LocalModel {
            id: "fixture".into(),
            generation: new_id(),
            token: new_id(),
            port: 8000,
            pid: 42,
        };
        service.link_managed(&*service.conn()?, p, &fixture, "none", 8192, json!({}))?;
        let links = service.connections.lock().unwrap();
        let metrics = out.metrics(&links[p], 300, 40, 1024, true);
        assert_eq!(metrics["managed"], true);
        assert_eq!(metrics["backend"], "Basalt");
        assert!(!metrics.to_string().contains(&fixture.token));
        assert!(!metrics.to_string().contains(&fixture.generation));
        Ok(())
    }

    #[test]
    fn basalt_nested_counts_are_integers_bounded_by_their_totals() -> Result<()> {
        let info = ConnectionInfo::new(&json!({"engine":"Basalt","model":"fixture","port":8000}))?;
        for (cached, reasoning, expected) in [
            (json!(12), json!(3), json!([12, 3])),
            (json!(0), json!(0), json!([0, 0])),
            (json!(16), json!(6), json!([null, null])),
            (json!(-1), json!(1.5), json!([null, null])),
            (json!("5"), json!(true), json!([null, null])),
        ] {
            let frame = json!({"choices":[],"usage":{
                "prompt_tokens":15,"completion_tokens":5,"total_tokens":20,
                "prompt_tokens_details":{"cached_tokens":cached},
                "completion_tokens_details":{"reasoning_tokens":reasoning}
            }});
            let mut out = Stream::default();
            out.accept(
                &frame.to_string(),
                Instant::now(),
                &mut |_, _| unreachable!(),
            )?;
            let metrics = out.metrics(&info, 300, 40, 1024, true);
            assert_eq!(
                json!([metrics["cachedPrompt"], metrics["reasoning"]]),
                expected
            );
            assert!(metrics.get("thinkingMs").is_none());
            assert_eq!(metrics["total"], 20);
        }
        Ok(())
    }

    #[test]
    fn thinking_time_is_recorded_only_for_distinct_streamed_reasoning() -> Result<()> {
        let info = ConnectionInfo::new(&json!({"engine":"Basalt","model":"fixture","port":8000}))?;
        let job = json!({"kind":"chat","id":"j","project":"p","chat":"c","spec":{"message":"m"}});
        for (marker, timed) in [
            (json!({"reasoning_content":"x"}), true),
            (json!({"reasoning":"x"}), true),
            (json!({"reasoning_content":""}), false),
            (json!({"role":"assistant"}), false),
        ] {
            let frames = std::cell::RefCell::new(Vec::new());
            let emit = |frame| frames.borrow_mut().push(frame);
            let mut out = Stream {
                thinking: Thinking::new(&job, &emit),
                ..Default::default()
            };
            let mut visible = String::new();
            let began = Instant::now();
            for frame in [
                json!({"choices":[{"delta":marker}]}),
                json!({"choices":[{"delta":{"content":"OK"}}]}),
                json!({"choices":[{"delta":{"reasoning_content":"x"}}]}),
                json!({"choices":[],"usage":{"reasoning_tokens":8,"completion_tokens":9}}),
            ] {
                out.accept(&frame.to_string(), began, &mut |s, _| {
                    if timed {
                        assert_eq!(frames.borrow()[0]["phase"], "start");
                        assert_eq!(frames.borrow()[1]["phase"], "end");
                    }
                    visible.push_str(s);
                    Ok(())
                })?;
            }
            out.accept("[DONE]", began, &mut |_, _| unreachable!())?;
            let reply = out.account(&info, began, 40, 1024, Ok(()))?;
            assert_eq!(visible, "OK");
            assert_eq!(reply.text, "OK");
            assert!(reply.metrics["ttft"].is_u64());
            assert_eq!(reply.metrics["thinkingMs"].is_u64(), timed);
            if timed {
                assert_eq!(frames.borrow().len(), 2);
                assert_eq!(
                    frames.borrow()[1]["thinkingMs"],
                    reply.metrics["thinkingMs"]
                );
            } else {
                assert!(frames.borrow().is_empty());
            }
            assert!(reply.metrics.get("thinkingOnly").is_none());
            assert!(reply.metrics.get("reasoning_content").is_none());
        }
        Ok(())
    }
}
