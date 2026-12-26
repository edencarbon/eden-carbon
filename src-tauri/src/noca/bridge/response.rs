//! Project only the fields needed to carry a verified success back through
//! the router. No reasoning text, raw error, headers or extra fields leave
//! the Windows client. A failed check sends only a generic HTTP rejection.
use super::{Outcome, target::Sample};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
struct Completion {
    model: String,
    choices: Vec<Choice>,
}

#[derive(Deserialize)]
struct Choice {
    index: u8,
    finish_reason: String,
    message: Message,
}

#[derive(Deserialize)]
struct Message {
    role: String,
    content: Option<String>,
    tool_calls: Option<Vec<Call>>,
    function_call: Option<Value>,
    refusal: Option<String>,
}

#[derive(Deserialize)]
struct Call {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    function: Function,
}

#[derive(Deserialize)]
struct Function {
    name: String,
    arguments: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Code {
    code: String,
}

pub(super) fn project(bytes: &[u8], model: &str, sample: &Sample) -> Result<Vec<u8>, Outcome> {
    use Outcome::{Invalid, Mismatch};
    let data: Completion = serde_json::from_slice(bytes).map_err(|_| Invalid)?;
    let [choice] = data.choices.as_slice() else {
        return Err(Invalid);
    };
    if data.model != model || choice.index != 0 || choice.message.role != "assistant" {
        return Err(Invalid);
    }
    let m = &choice.message;
    if m.function_call.is_some() || !m.refusal.as_deref().unwrap_or("").is_empty() {
        return Err(Mismatch);
    }
    let calls = m.tool_calls.as_deref().unwrap_or(&[]);
    let text = m.content.as_deref().unwrap_or("");
    let message = if sample.slot == 2 {
        if choice.finish_reason != "stop"
            || !calls.is_empty()
            || text.trim_matches([' ', '\n', '\r', '\t']) != sample.answer
            || text.len() > 32
        {
            return Err(Mismatch);
        }
        json!({"role":"assistant","content":text})
    } else {
        let [call] = calls else {
            return Err(Mismatch);
        };
        if !text.is_empty()
            || choice.finish_reason != "tool_calls"
            || call.kind != "function"
            || call.id.is_empty()
            || call.id.len() > 128
            || !call
                .id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._:-".contains(&c))
            || call.function.name != "eden_sample"
            || call.function.arguments.len() > 256
        {
            return Err(Mismatch);
        }
        let args: Code = serde_json::from_str(&call.function.arguments).map_err(|_| Mismatch)?;
        if args.code != sample.answer {
            return Err(Mismatch);
        }
        json!({"role":"assistant","content":null,"tool_calls":[{
            "id":call.id,"type":call.kind,"function":{
                "name":call.function.name,"arguments":call.function.arguments
            }
        }]})
    };
    serde_json::to_vec(&json!({"model":data.model,"choices":[{
        "index":choice.index,"finish_reason":choice.finish_reason,"message":message
    }]}))
    .map_err(|_| Invalid)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample(slot: usize, answer: &str) -> Sample {
        Sample {
            nonce: "unused".into(),
            slot,
            answer: answer.into(),
            body: Value::Null,
        }
    }
    #[test]
    fn strip_extra_fields_and_refuse_forged_calls() {
        let sample = sample(0, "C0FFEE");
        let mut reply = json!({"model":"fixture","auxiliary":"NEVER_FORWARD","choices":[{
            "index":0,"finish_reason":"tool_calls",
            "message":{"role":"assistant","reasoning":"NEVER_FORWARD",
                "tool_calls":[{"id":"call_1","type":"function",
                    "function":{"name":"eden_sample","arguments":"{\"code\":\"C0FFEE\"}"}}]}
        }]});
        let run = |v: &Value| project(v.to_string().as_bytes(), "fixture", &sample);
        let ok = String::from_utf8(run(&reply).unwrap()).unwrap();
        assert!(!ok.contains("NEVER_FORWARD"));
        for bad in [
            r#"{"code":"C0FFEE","extra":1}"#,
            r#"{"code":"WRONG","code":"C0FFEE"}"#,
            r#"{"code":"OTHER"}"#,
        ] {
            reply["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"] = json!(bad);
            assert_eq!(run(&reply), Err(Outcome::Mismatch));
        }
    }

    #[test]
    fn vision_requires_the_exact_observed_answer_and_model() {
        let sample = sample(2, "YRGB");
        let raw = br#"{"model":"fixture","choices":[{"index":0,"finish_reason":"stop","message":{"role":"assistant","content":"YRGB"}}]}"#;
        assert!(project(raw, "fixture", &sample).is_ok());
        assert_eq!(project(raw, "changed", &sample), Err(Outcome::Invalid));
    }
}
