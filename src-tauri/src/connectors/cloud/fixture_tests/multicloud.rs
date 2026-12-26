//! Responses are created directly in memory. The request builders never send.
use super::*;

fn make(engine: &str, model: &str, entry: Value) -> Result<ConnectionInfo> {
    let mut link = session(&json!({"engine":engine,"key":KEY,"consent":true,"authorized":true}))?;
    let mut models = BTreeSet::new();
    collect(engine, &entry, &mut models)?;
    link.models = models.into_iter().collect();
    link.pending = false;
    assert_eq!(link.models, vec![model.to_owned()]);
    assert!(activate(&mut link, &json!({"model":"unlisted"})).is_err());
    activate(&mut link, &json!({"model":model}))?;
    link.active = true;
    Ok(link)
}
fn google() -> Result<ConnectionInfo> {
    make(
        "Gemini",
        "gemini-fixture",
        json!({"models":[
        {"name":"models/gemini-fixture","supportedGenerationMethods":["generateContent"]},
        {"name":"models/gemini-fixture-image","supportedGenerationMethods":["generateContent"]},
        {"name":"models/gemini-other","supportedGenerationMethods":["embedContent"]},
        {"name":"models/gemini-a?bad","supportedGenerationMethods":["generateContent"]},
        {"name":"models/gemini-../fake","supportedGenerationMethods":["generateContent"]},
        {"name":"models/gemini-wrong"}]}),
    )
}
fn router_link() -> Result<ConnectionInfo> {
    let mut entries = vec![];
    for id in [
        "maker/text-v2:free",
        "openrouter/auto",
        "bad/x:online",
        "vendor/../test",
        "fake",
        "model/no?key",
        "model/xx:floor",
    ] {
        entries.push(
            json!({"id":id,"supported_parameters":["max_tokens"],"architecture":{
                "input_modalities":["text","image"],"output_modalities":["text"]
            }}),
        );
    }
    for kind in ["image", "audio"] {
        entries.push(
            json!({"id":"vendor/media","supported_parameters":["max_tokens"],"architecture":{
                "input_modalities":["text"],"output_modalities":[kind,"text"]
            }}),
        );
    }
    entries.push(json!({"id":"vendor/unknown","architecture":{
        "input_modalities":["text"],"output_modalities":["text"]}}));
    make("OpenRouter", "maker/text-v2:free", json!({"data":entries}))
}
fn sse(items: &[Value], done: bool) -> String {
    let mut body = String::from(": keep-alive\r\n\r\n");
    for item in items {
        body.push_str(&format!("data: {item}\r\n\r\n"));
    }
    if done {
        body.push_str("data: [DONE]\n\n");
    }
    body
}

#[test]
fn targets_auth_and_model_selection_are_scoped_to_the_actual_provider() -> Result<()> {
    let client = Client::builder().no_proxy().build()?;
    for (link, origin, models, path, header) in [
        (
            google()?,
            GEMINI,
            "/v1beta/models",
            "/v1beta/models/gemini-fixture:streamGenerateContent?alt=sse",
            "x-goog-api-key",
        ),
        (
            router_link()?,
            ROUTER,
            "/api/v1/models/user",
            "/api/v1/chat/completions",
            "authorization",
        ),
    ] {
        let auth = link.auth.as_ref().unwrap();
        for builder in [
            list_request(&client, origin, &link.engine, ""),
            client.post(link.url()?),
        ] {
            let request = headers(builder, &link.engine, auth).build()?;
            assert!(request.headers()[header].is_sensitive());
            assert_eq!(
                request.headers().contains_key("authorization"),
                header == "authorization"
            );
            assert!(!request.headers().contains_key("x-api-key"));
            assert!(!request.url().as_str().contains(KEY));
            assert_eq!(request.url().origin().ascii_serialization(), origin);
            assert!(!format!("{request:?}").contains(KEY));
            if request.method().as_str() == "GET" {
                assert_eq!(request.url().path(), models)
            } else {
                assert_eq!(request.url().as_str(), format!("{origin}{path}"))
            }
        }
        let body = link.request("reviewed", 75, 0.2);
        assert!(!body.to_string().contains(KEY));
        assert!(!link.describe().to_string().contains(KEY));
        if link.engine == "Gemini" {
            assert_eq!(body["contents"][0]["parts"][0]["text"], "reviewed");
            assert_eq!(body["generationConfig"]["maxOutputTokens"], 75);
            assert!(body["stream"].is_null());
        } else {
            assert_eq!(body["provider"]["allow_fallbacks"], false);
            assert_eq!(body["provider"]["data_collection"], "deny");
            assert_eq!(body["messages"][0]["content"], "reviewed");
            assert_eq!(body["max_tokens"], 75);
        }
    }
    let mut invalid = google()?;
    invalid.model = "gemini-x?key=hidden".into();
    assert!(invalid.url().is_err());
    invalid.engine = "other".into();
    assert!(invalid.url().is_err());
    assert!(
        session(&json!({"key":KEY,"engine":"Gemini","consent":false,"authorized":true})).is_err()
    );
    Ok(())
}

#[test]
fn page_token_is_an_opaque_query_value_not_an_origin_or_another_parameter() -> Result<()> {
    let token = "A+B/==&extra=something";
    let page = json!({"nextPageToken":token});
    assert_eq!(next_page("Gemini", &page, "")?, Some(token));
    assert!(next_page("Gemini", &page, token).is_err());
    let request = list_request(
        &Client::builder().no_proxy().build()?,
        GEMINI,
        "Gemini",
        token,
    )
    .build()?;
    assert_eq!(request.url().query_pairs().count(), 2);
    assert_eq!(request.url().query_pairs().last().unwrap().1, token);
    assert!(next_page("Gemini", &json!({"nextPageToken":"a\nb"}), "").is_err());
    assert_eq!(next_page("OpenRouter", &page, "")?, None);
    Ok(())
}

#[test]
fn google_text_skips_thoughts_and_counts_cache_and_reasoning_once() -> Result<()> {
    let link = google()?;
    let start = json!({"candidates":[{"content":{"role":"model","parts":[
      {"text":PRIVATE,"thought":true},{"functionCall":{"args":{"text":PRIVATE}}},{"text":"Caffè"}
    ]}}],"usageMetadata":{"promptTokenCount":2,"totalTokenCount":2}});
    let end = json!({"candidates":[{"index":0,"content":{"parts":[{"text":" ☕"}]},"finishReason":"MAX_TOKENS"}],
      "usageMetadata":{"promptTokenCount":12,"cachedContentTokenCount":4,"candidatesTokenCount":2,"thoughtsTokenCount":5,"totalTokenCount":19}});
    let got = decode(
        &link,
        received(
            200,
            "text/event-stream",
            &sse(&[start.clone(), end], false),
            1,
        )?,
        110,
        || true,
    )?;
    assert_eq!(got["text"], "Caffè ☕");
    assert_eq!(got["metrics"]["total"], 19);
    assert_eq!(got["metrics"]["output"], 7);
    assert_eq!(got["metrics"]["reasoning"], 5);
    assert_eq!(got["metrics"]["cachedPrompt"], 4);
    assert_eq!(got["metrics"]["finish"], "length");
    assert!(!got.to_string().contains(PRIVATE));
    for event in [
        start,
        json!({"promptFeedback":{"blockReason":"SAFETY"}}),
        json!({"candidates":[{"finishReason":"SAFETY","content":{"parts":[{"text":PRIVATE}]}}]}),
        json!({"type":"message_stop"}),
        json!({"candidates":[{"content":{"role":"user","parts":[{"text":PRIVATE}]},"finishReason":"STOP"}]}),
    ] {
        let err = decode(
            &link,
            received(200, "text/event-stream", &sse(&[event], false), 3)?,
            110,
            || true,
        )
        .unwrap_err();
        assert!(!err.to_string().contains(PRIVATE));
    }
    Ok(())
}

#[test]
fn router_requires_terminal_reason_and_done_with_or_without_usage() -> Result<()> {
    let link = router_link()?;
    let start = json!({"choices":[{"index":0,"delta":{"content":"Hi","reasoning":PRIVATE}}]});
    let end = json!({"choices":[{"index":0,"delta":{"content":""},"finish_reason":"stop"}]});
    let usage = json!({"choices":[{"index":0,"delta":{},"finish_reason":"stop"}],
        "usage":{"prompt_tokens":12,"completion_tokens":3,"total_tokens":15,"extra":PRIVATE}});
    let payload = sse(&[start.clone(), end.clone(), usage.clone()], true);
    let ok = decode(
        &link,
        received(200, "text/event-stream", &payload, 2)?,
        95,
        || true,
    )?;
    assert_eq!(ok["text"], "Hi");
    assert_eq!(ok["metrics"]["total"], 15);
    assert!(!ok.to_string().contains(PRIVATE));
    let partial = sse(&[start.clone(), end.clone()], true);
    let estimated = decode(
        &link,
        received(200, "text/event-stream", &partial, 7)?,
        95,
        || true,
    )?;
    assert_eq!(estimated["metrics"]["budgetTokens"], 95);
    assert_eq!(estimated["metrics"]["estimated"], true);
    for stream in [
        sse(&[start.clone(), end.clone()], false),
        sse(&[start.clone()], true),
        sse(&[start.clone(), end.clone(), start.clone(), usage], true),
        sse(&[start.clone(), json!({"error":{"message":PRIVATE}})], true),
        sse(
            &[
                start,
                json!({"choices":[{"finish_reason":"content_filter"}]}),
            ],
            true,
        ),
    ] {
        let err = decode(
            &link,
            received(200, "text/event-stream", &stream, 5)?,
            95,
            || true,
        )
        .unwrap_err();
        assert!(!err.to_string().contains(PRIVATE));
    }
    Ok(())
}
