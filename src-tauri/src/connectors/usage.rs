//! Preserve only known numeric counts and local estimates. Never put an API
//! response, key or error body into a failed message's metrics.
use super::*;

impl Stream {
    pub(super) fn metrics(
        &self,
        info: &ConnectionInfo,
        elapsed: u64,
        reserve: u64,
        context: u64,
        ended: bool,
    ) -> Value {
        let read = |key: &str| self.usage[key].as_u64().filter(|v| *v <= 10_000_000);
        let prompt = read("prompt_tokens");
        let output = read("completion_tokens");
        let (cache_read, cache_write) = if info.engine == "Anthropic" {
            (
                read("cache_read_input_tokens"),
                read("cache_creation_input_tokens"),
            )
        } else {
            (None, None)
        };
        let observed = prompt.unwrap_or(0)
            + output.unwrap_or(0)
            + cache_read.unwrap_or(0)
            + cache_write.unwrap_or(0);
        // A message_start count is not a final total. In particular its
        // initial output_tokens may be zero while generation is in progress.
        let reported = read("total_tokens")
            .filter(|&n| n >= observed && n > 0)
            .or_else(|| (ended && prompt.is_some() && output.is_some()).then_some(observed));
        let charge = reported.unwrap_or_else(|| reserve.max(observed));
        let cloud = info.port == 0;
        // Local service benchmarks historically consume total directly.
        let total = if cloud { reported } else { Some(charge) };
        json!({
            "backend":info.engine, "model":info.model, "external":true,
            "engine":if cloud {"API"} else {"Servizio locale"}, "cloud":cloud,
            "ttft":self.first, "duration":elapsed, "finish":self.turn.finish(&self.finish), "context":context,
            "prompt":prompt, "output":output, "total":total, "cacheRead":cache_read,
            "cacheWrite":cache_write, "cachedPrompt":read("cached_tokens").filter(|&n| prompt.is_some_and(|p| n<=p)),
            "reasoning":read("reasoning_tokens").filter(|&n| output.is_some_and(|p| n<=p)),
            "budgetTokens":charge, "estimated":reported.is_none(),
            "partialUsage":!ended
        })
    }
}

#[derive(Debug)]
struct Interrupted {
    detail: String,
    metrics: Value,
}

impl std::fmt::Display for Interrupted {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(&self.detail)
    }
}

pub(super) fn interrupted(error: anyhow::Error, metrics: Value) -> anyhow::Error {
    let detail = crate::jobs::safe_error(&error);
    error.context(Interrupted { detail, metrics })
}

/// Keep usage even when a late cancellation wins the race with a complete
/// response. Never persist data from the error itself.
pub(crate) fn interrupted_metrics(response: &Result<Value>) -> Option<Value> {
    match response {
        Ok(v) if v["metrics"]["cloud"] == true => Some(v["metrics"].clone()),
        Err(e) => e.downcast_ref::<Interrupted>().map(|v| v.metrics.clone()),
        _ => None,
    }
}
