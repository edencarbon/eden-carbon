use serde_json::{Value, json};

fn chat_attempt(job: &Value) -> Option<u64> {
    // next_job reads the row before incrementing its attempt in SQLite.
    (job["kind"] == "chat").then(|| job["attempt"].as_u64().unwrap_or(0) + 1)
}

/// Only a separate, structured delta can start this interval. Waiting for
/// the engine, reading the prompt and counts in a usage trailer do not.
#[derive(Default)]
pub(crate) struct Thinking<'a> {
    target: Option<(&'a Value, &'a dyn Fn(Value))>,
    started: Option<u64>,
    visible: bool,
    elapsed: Option<u64>,
}

impl<'a> Thinking<'a> {
    pub(crate) fn new(job: &'a Value, emit: &'a dyn Fn(Value)) -> Self {
        Self {
            target: Some((job, emit)),
            ..Self::default()
        }
    }

    fn emit(&self, phase: &str, ms: u64, only: bool) {
        let Some((job, send)) = self.target else {
            return;
        };
        let Some(attempt) = chat_attempt(job) else {
            return;
        };
        let mut frame = json!({
            "kind":"thinking", "phase":phase, "thinkingMs":ms,
            "id":job["id"], "chat":job["chat"], "project":job["project"],
            "message":job["spec"]["message"], "attempt":attempt
        });
        if only {
            frame["thinkingOnly"] = json!(true);
        }
        send(frame);
    }

    pub(crate) fn observe(&mut self, delta: &Value, text: Option<&str>, ms: u64) {
        if self.visible {
            return;
        }
        if text.is_some_and(|s| !s.trim().is_empty()) {
            self.visible = true;
            if let Some(started) = self.started.take() {
                let elapsed = ms.saturating_sub(started);
                self.elapsed = Some(elapsed);
                self.emit("end", elapsed, false);
            }
        } else if self.started.is_none()
            && ["reasoning_content", "reasoning"]
                .iter()
                .any(|key| delta[*key].as_str().is_some_and(|s| !s.trim().is_empty()))
        {
            self.started = Some(ms);
            self.emit("start", 0, false);
        }
    }

    pub(crate) fn record(&self, metrics: &mut Value) {
        if let Some(ms) = self.elapsed {
            metrics["thinkingMs"] = json!(ms);
        }
    }

    /// Call only after a validated end of stream. An interrupted transfer
    /// must never look like a model that finished without answering.
    pub(crate) fn empty_reply(
        &mut self,
        ms: u64,
        finish: &str,
        fallback: &'static str,
    ) -> anyhow::Error {
        if matches!(finish, "" | "stop" | "length")
            && let Some(started) = self.started.take()
        {
            let elapsed = ms.saturating_sub(started);
            self.emit("end", elapsed, true);
            return anyhow::anyhow!(ThinkingOnly(elapsed));
        }
        anyhow::anyhow!(fallback)
    }
}

#[derive(Debug)]
pub(crate) struct ThinkingOnly(pub(super) u64);

impl std::fmt::Display for ThinkingOnly {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str("Il modello ha ragionato senza produrre una risposta. Prova ad aumentare il limite di risposta.")
    }
}

impl std::error::Error for ThinkingOnly {}

/// Positions are UTF-16 code units, like JavaScript string offsets. Count only
/// new deltas, even when a write commits midway through an unsent batch.
pub(super) struct Batch {
    text: String,
    attempt: Option<u64>,
    sent: usize,
    total: usize,
    saved: usize,
}

impl Batch {
    pub(super) fn new(job: &Value) -> Self {
        Self {
            text: String::new(),
            attempt: chat_attempt(job),
            sent: 0,
            total: 0,
            saved: 0,
        }
    }

    pub(super) fn push(&mut self, text: &str) {
        self.text.push_str(text);
        if self.attempt.is_some() {
            self.total += text.encode_utf16().count();
        }
    }

    pub(super) fn is_empty(&self) -> bool {
        self.text.is_empty()
    }

    pub(super) fn saved(&mut self) {
        self.saved = self.total;
    }

    pub(super) fn take(&mut self, id: &str, chat: &str, project: &str, message: &str) -> Value {
        let mut frame = json!({
            "kind":"chunk", "id":id, "chat":chat, "project":project,
            "message":message, "text":self.text
        });
        if let Some(attempt) = self.attempt {
            frame["attempt"] = json!(attempt);
            frame["offset"] = json!(self.sent);
            frame["savedThrough"] = json!(self.saved);
            self.sent = self.total;
        }
        self.text.clear();
        frame
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn chat() -> Value {
        json!({"kind":"chat","id":"job","project":"p","chat":"c","attempt":1,"spec":{"message":"m"}})
    }

    #[test]
    fn thinking_events_exclude_wait_and_report_only_the_first_interval() {
        let job = chat();
        let events = RefCell::new(Vec::new());
        let emit = |frame| events.borrow_mut().push(frame);
        let mut timer = Thinking::new(&job, &emit);
        timer.observe(&json!({"role":"assistant"}), None, 100);
        timer.observe(&json!({"reasoning_content":" "}), None, 300);
        timer.observe(&json!({"reasoning_content":"x"}), None, 1_000);
        timer.observe(&json!({"reasoning_content":"x"}), None, 1_600);
        timer.observe(&json!({}), Some("\n"), 1_900);
        timer.observe(&json!({}), Some("OK"), 3_540);
        timer.observe(&json!({"reasoning":"x"}), None, 4_000);
        timer.observe(&json!({}), Some("."), 5_000);
        assert_eq!(
            *events.borrow(),
            vec![
                json!({"kind":"thinking","id":"job","project":"p","chat":"c","message":"m",
                "attempt":2,"phase":"start","thinkingMs":0}),
                json!({"kind":"thinking","id":"job","project":"p","chat":"c","message":"m",
                "attempt":2,"phase":"end","thinkingMs":2540}),
            ]
        );
        let mut metrics = json!({"ttft":3540});
        timer.record(&mut metrics);
        assert_eq!(metrics, json!({"ttft":3540,"thinkingMs":2540}));
    }

    #[test]
    fn thinking_only_needs_a_clean_end_and_never_completes_a_reply() {
        let job = chat();
        let events = RefCell::new(Vec::new());
        let emit = |frame| events.borrow_mut().push(frame);
        let mut timer = Thinking::new(&job, &emit);
        timer.observe(&json!({"reasoning":"x"}), None, 250);
        let mut metrics = json!({});
        timer.record(&mut metrics);
        assert_eq!(metrics, json!({}));
        assert_eq!(events.borrow().len(), 1);
        let error = timer.empty_reply(1_750, "length", "empty");
        assert_eq!(error.downcast_ref::<ThinkingOnly>().unwrap().0, 1_500);
        assert_eq!(
            events.borrow()[1],
            json!({
                "kind":"thinking","id":"job","project":"p","chat":"c","message":"m",
                "attempt":2,"phase":"end","thinkingMs":1500,"thinkingOnly":true
            })
        );
        let mut silent = Thinking::new(&job, &emit);
        assert!(
            silent
                .empty_reply(10, "stop", "empty")
                .downcast_ref::<ThinkingOnly>()
                .is_none()
        );
        assert_eq!(events.borrow().len(), 2);
    }

    #[test]
    fn thinking_does_not_infer_an_interval_from_one_combined_chunk() {
        let job = chat();
        let mut timer = Thinking::new(&job, &|_| panic!("unexpected timer event"));
        timer.observe(&json!({"reasoning":"x","content":"OK"}), Some("OK"), 620);
        let mut metrics = json!({});
        timer.record(&mut metrics);
        assert_eq!(metrics, json!({}));
    }

    #[test]
    fn chat_offsets_use_javascript_lengths_and_only_committed_prefixes() {
        let mut batch = Batch::new(&json!({"kind":"chat","attempt":1}));
        batch.push("A😀");
        let first = batch.take("job", "chat", "project", "message");
        assert_eq!(
            first,
            json!({"kind":"chunk","id":"job","project":"project","chat":"chat",
                "message":"message","text":"A😀","offset":0,"savedThrough":0,"attempt":2})
        );
        assert!(batch.is_empty());
        batch.push("e");
        batch.saved();
        batch.push("\u{301}");
        let middle = batch.take("job", "chat", "project", "message");
        assert_eq!(middle["text"], "e\u{301}");
        assert_eq!(middle["offset"], 3);
        assert_eq!(middle["savedThrough"], 4);
        batch.saved();
        batch.push("fine");
        let last = batch.take("job", "chat", "project", "message");
        assert_eq!(last["offset"], 5);
        assert_eq!(last["savedThrough"], 5);
    }

    #[test]
    fn non_chat_jobs_keep_their_unpositioned_events() {
        let mut batch = Batch::new(&json!({"kind":"flow","attempt":0}));
        batch.push("a");
        batch.push("b");
        assert_eq!(
            batch.take("job", "", "project", ""),
            json!({"kind":"chunk","id":"job","chat":"","project":"project","message":"","text":"ab"})
        );
    }
}
