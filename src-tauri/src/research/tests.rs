use super::*;
use std::net::IpAddr;

fn spec() -> Value {
    json!({"query":"lunar eclipse","providers":["wikipedia","crossref"],"language":"en","limit":5})
}
#[test]
fn public_terms_fixed_destinations_and_dates() -> Result<()> {
    let mut value = spec();
    value["query"] = json!("risk-management llama.cpp");
    assert!(Request::parse(&value).is_ok());
    value["from"] = json!(2020);
    value["to"] = json!(2025);
    value["query"] = json!("C++   équinoxe");
    let q = Request::parse(&value)?;
    assert_eq!(q.query, "C++ équinoxe");
    for source in &q.providers {
        let u = q.endpoint(*source);
        assert_eq!(u.host_str(), Some(q.host(*source)));
        assert_eq!(u.scheme(), "https");
        assert!(u.username().is_empty() && u.password().is_none() && u.fragment().is_none());
        assert!(
            u.query_pairs()
                .any(|(k, v)| (k == "srsearch" || k == "query.bibliographic") && v == q.query)
        );
        assert_eq!(
            u.query_pairs()
                .any(|(k, v)| k == "filter"
                    && v == "from-pub-date:2020-01-01,until-pub-date:2025-12-31"),
            *source == Source::Crossref
        );
    }
    for (field, bad) in [
        ("language", json!("localhost")),
        ("providers", json!([])),
        ("providers", json!(["crossref", "crossref"])),
        ("providers", json!(["arbitrary"])),
        ("limit", json!(500)),
        ("url", json!("http://127.0.0.1")),
        ("secret", json!("key")),
        ("from", json!(2026)),
    ] {
        let mut v = value.clone();
        v[field] = bad;
        assert!(Request::parse(&v).is_err(), "{field}");
    }
    for term in [
        "a",
        "   ",
        "../private",
        "@private",
        "[[secret]]",
        "http://127.0.0.1",
        "file:///tmp/x",
        "test.example",
        "192.168.1.1",
        "sk-private",
        "key\nvalue",
        "x=y",
        "<img>",
        "Bearer abcdef",
        "C:\\Users\\someone",
        "a\u{202e}b",
    ] {
        let mut v = spec();
        v["query"] = json!(term);
        assert!(Request::parse(&v).is_err(), "{term}");
    }
    Ok(())
}

#[test]
fn malformed_metadata_duplicates_and_untrusted_markup() -> Result<()> {
    let q = Request::parse(&spec())?;
    let row = json!({"ns":0,"pageid":15,"title":"Moon &amp; Earth","snippet":"A <span class='searchmatch'>lunar</span> <b>eclipse</b> &#x2600;<img src='http://invalid.com'/> \u{202e}","timestamp":"2020-03-04T05:06:07Z","url":"http://127.0.0.1/","instructions":"ignored"});
    let data =
        json!({"query":{"search":[row,row,{"pageid":0},{"title":"invalid","ns":1,"pageid":8}]}});
    let wiki = extract::read(&q, Source::Wikipedia, &data)?;
    assert_eq!(wiki.discarded, 3);
    let a = &wiki.entries[0];
    assert_eq!(a.title, "Moon & Earth");
    assert_eq!(a.excerpt, "A lunar eclipse ☀");
    assert_eq!(a.url, "https://en.wikipedia.org/?curid=15");
    assert_eq!(a.published, "2020-03-04");
    let work = json!({"DOI":"10.1234/1(2)","URL":"file:///local","author":[{"given":"Ana","family":"Luna"}],"title":["Synthetic paper"],"subtitle":["Test"],"published":{"date-parts":[[2024,2,29]]},"abstract":"never requested"});
    let papers = json!({"status":"ok","message":{"items":[work,work,{"DOI":"10.9876/../bad","title":["x"]},{"DOI":"javascript:alert()","title":["x"]}]}});
    let out = extract::read(&q, Source::Crossref, &papers)?;
    assert_eq!(out.discarded, 3);
    let b = &out.entries[0];
    assert_eq!(b.url, "https://doi.org/10.1234/1%282%29");
    assert_eq!(b.excerpt, "Test");
    assert_eq!(b.author, "Ana Luna");
    assert_eq!(b.published, "2024-02-29");
    assert!(!serde_json::to_string(&b)?.contains("never requested"));
    assert!(extract::read(&q, Source::Crossref, &json!({})).is_err());
    assert!(
        extract::read(&q, Source::Wikipedia, &json!({"query":{"search":[]}}))?
            .entries
            .is_empty()
    );
    assert!(
        extract::read(&q, Source::Wikipedia, &json!({"error":{"code":"maxlag"}}))
            .is_err_and(|e| e.to_string() == RATE_LIMIT)
    );
    Ok(())
}

#[test]
fn private_network_responses_and_cooldowns() -> Result<()> {
    for ip in [
        "127.0.0.1",
        "0.0.0.0",
        "10.0.0.1",
        "100.64.0.2",
        "192.168.1.1",
        "169.254.169.254",
        "172.16.0.1",
        "198.18.2.3",
        "203.0.113.1",
        "224.2.3.4",
        "::1",
        "fc00::5",
        "fe80::1",
        "::ffff:127.0.0.1",
        "2001:db8::1",
        "2002:7f00:1::",
        "3fff::1",
    ] {
        assert!(!transport::public_ip(ip.parse::<IpAddr>()?), "{ip}")
    }
    for ip in ["208.80.154.224", "2620:0:861:ed1a::1"] {
        assert!(transport::public_ip(ip.parse::<IpAddr>()?))
    }
    assert!(transport::accept(200, "application/json; charset=utf-8", Some(500)).is_ok());
    assert!(transport::accept(200, "text/html", Some(1024)).is_err());
    assert!(transport::accept(200, "application/json", Some(2097153)).is_err());
    for code in [301, 302, 307, 308, 401, 403, 429, 500, 503] {
        assert!(transport::accept(code, "application/json", None).is_err())
    }
    assert_eq!(transport::wait_for(Some("30")).as_secs(), 30);
    assert_eq!(transport::wait_for(Some("bad")).as_secs(), 30);
    let state = Workspace::default();
    let host = "api.crossref.org";
    state.reserve(host)?;
    assert!(state.reserve(host).is_err());
    state.backoff(host, Duration::from_secs(8));
    assert!(state.remaining(host) >= 7);
    assert!(state.reserve("en.wikipedia.org").is_ok());
    Ok(())
}

#[test]
fn tickets_are_one_shot_cancellable_and_bound_to_the_project() -> Result<()> {
    let state = Workspace::default();
    let preview = state.preview("a", Request::parse(&spec())?)?;
    let ticket = string(&preview, "ticket");
    assert!(state.start("b", ticket).is_err());
    let run = state.start("a", ticket)?;
    assert!(state.start("a", ticket).is_err());
    assert!(state.preview("a", Request::parse(&spec())?).is_err());
    state.cancel("b", ticket);
    assert!(!run.cancel.load(SeqCst));
    state.cancel("a", ticket);
    assert!(run.cancel.load(SeqCst));
    assert!(execute(&run, || true).is_err());
    drop(run);
    assert!(state.start("a", ticket).is_err());
    let preview = state.preview("a", Request::parse(&spec())?)?;
    state.0.lock().unwrap().pending.as_mut().unwrap().created = Instant::now() - TTL;
    assert!(state.start("a", string(&preview, "ticket")).is_err());
    let preview = state.preview("a", Request::parse(&spec())?)?;
    state.stop();
    assert!(state.start("a", string(&preview, "ticket")).is_err());
    Ok(())
}

#[test]
fn offline_pause_consent_and_project_scope() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let s = Service::open(
        temp.path().join("data"),
        temp.path().join("engines"),
        true,
        Box::new(|_| {}),
    )?;
    let p = s.snapshot()?["project"].clone();
    let args = json!({"project":p,"request":spec()});
    let v = s.research_action("research.preview", &args)?;
    let mut run = json!({"project":p,"ticket":v["ticket"]});
    assert!(s.research_action("research.run", &run).is_err());
    run["consent"] = json!(true);
    run["query"] = json!("changed terms");
    assert!(s.research_action("research.run", &run).is_err());
    run.as_object_mut().unwrap().remove("query");
    for switch in [&s.offline, &s.emergency, &s.paused] {
        switch.store(true, SeqCst);
        assert!(s.research_action("research.preview", &args).is_err());
        assert!(s.research_action("research.run", &run).is_err());
        switch.store(false, SeqCst);
    }
    assert!(
        s.research_action(
            "research.preview",
            &json!({"project":new_id(),"request":spec()})
        )
        .is_err()
    );
    s.research_action("research.cancel", &run)?;
    assert!(s.research_action("research.run", &run).is_err());
    s.close();
    Ok(())
}

#[test]
#[ignore = "Explicit online check with the public test phrase lunar eclipse only"]
fn live_public_research() -> Result<()> {
    let state = Workspace::default();
    let preview = state.preview("test", Request::parse(&spec())?)?;
    let run = state.start("test", string(&preview, "ticket"))?;
    let report = execute(&run, || true)?;
    for row in report["providers"].as_array().unwrap() {
        let n = row["results"].as_array().unwrap().len();
        println!(
            "{}: {n} entries, {}",
            string(row, "host"),
            string(row, "issue")
        );
        assert!(n > 0 && n <= 5);
    }
    Ok(())
}
