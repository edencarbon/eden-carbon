use serde_json::{Value, json};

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
        // next_job reads the row before incrementing its attempt in SQLite.
        let attempt = (job["kind"] == "chat").then(|| job["attempt"].as_u64().unwrap_or(0) + 1);
        Self {
            text: String::new(),
            attempt,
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
