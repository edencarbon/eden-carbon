use super::*;

#[test]
fn voice_permissions_and_expiry_are_fail_closed() -> Result<()> {
    let state = Workspace::default();
    let p = new_id();
    let begin = |args: &Value| state.begin(&p, args, state.ticket());
    assert!(begin(&json!({"input":true})).is_err());
    assert!(begin(&json!({"consent":true})).is_err());
    let token = begin(&json!({"consent":true,"input":true}))?;
    let mut op = json!({"session":token["session"],"sequence":1,"consent":false});
    assert!(state.start(&p, &op, true).is_err());
    op["consent"] = true.into();
    assert!(state.start(&new_id(), &op, true).is_err());
    assert!(state.start(&p, &op, false).is_err());
    let (flag, _) = state.start(&p, &op, true)?;
    assert!(state.start(&p, &op, true).is_err());
    op["sequence"] = 2.into();
    assert!(state.start(&p, &op, true).is_err());
    state.stop(&p, &op, false)?;
    assert!(flag.load(SeqCst));
    assert!(state.start(&p, &op, true).is_err());
    op["sequence"] = 3.into();
    let (flag, _) = state.start(&p, &op, true)?;
    state.stop(&p, &json!({"session":token["session"],"sequence":1}), false)?;
    assert!(!flag.load(SeqCst));
    state.stop(&p, &op, true)?;
    assert!(flag.load(SeqCst));
    op["sequence"] = 4.into();
    assert!(state.start(&p, &op, true).is_err());
    let token = begin(&json!({"consent":true,"output":true}))?;
    op["session"] = token["session"].clone();
    state.session.lock().unwrap().as_mut().unwrap().end = Instant::now();
    assert!(state.start(&p, &op, false).is_err());
    Ok(())
}

#[test]
fn only_new_voice_grants_take_a_ticket() {
    let state = Workspace::default();
    let initial = state.ticket();
    let read = json!({"output":true,"consent":true});
    let call = json!({"input":true,"output":true,"call":true,"autoSend":true,"consent":true});
    for args in [&read, &call] {
        assert!(state.ipc_ticket("voice.begin", args, || false).is_err());
        let ticket = state.ipc_ticket("voice.begin", args, || true).unwrap();
        assert_eq!(ticket, Some(initial));
    }
    assert!(
        state
            .ipc_ticket("voice.call.send", &call, || false)
            .is_err()
    );
    assert_eq!(
        state.ipc_ticket("voice.call.send", &call, || true),
        Ok(None)
    );
    for method in [
        "voice.stop",
        "voice.revoke",
        "voice.synthesize",
        "voice.recognize",
        "voice.inventory",
    ] {
        let ticket = state.ipc_ticket(method, &read, || panic!("focus checked for {method}"));
        assert_eq!(ticket, Ok(None), "{method}");
    }
    assert_eq!(state.ticket(), initial);
}

#[test]
fn blur_invalidates_pending_grants_but_keeps_manual_session_under_user_control() -> Result<()> {
    let state = Workspace::default();
    let p = new_id();
    let both = json!({"input":true,"output":true,"consent":true});
    let grant = state.begin(&p, &both, state.ticket())?;
    let mut op = json!({"session":grant["session"],"sequence":1,"consent":true});
    let (playing, _) = state.start(&p, &op, false)?;
    let pending = state
        .ipc_ticket("voice.begin", &both, || {
            // A blur and a return can race the native focus check itself.
            assert!(state.revoke_call().is_none());
            true
        })
        .unwrap()
        .unwrap();
    assert!(state.begin(&p, &both, pending).is_err());
    assert!(!playing.load(SeqCst));
    state.stop(&p, &op, false)?;
    assert!(playing.load(SeqCst));

    // The local voice page explicitly stops dictation on blur and allows a
    // new user-initiated operation in the same manual session afterwards.
    op["sequence"] = 2.into();
    let (listening, _) = state.start(&p, &op, true)?;
    assert!(state.revoke_call().is_none());
    state.stop(&p, &op, false)?;
    assert!(listening.load(SeqCst));
    assert!(state.start(&p, &op, true).is_err());
    op["sequence"] = 3.into();
    let (again, _) = state.start(&p, &op, true)?;
    state.stop(&p, &op, true)?;
    assert!(again.load(SeqCst));
    Ok(())
}

#[test]
fn voice_rejects_bad_audio_text_and_parameters() {
    for sample in [
        "!".into(),
        "file:///test.wav".into(),
        STANDARD.encode([1, 2]),
        STANDARD.encode([100u8; 3201]),
        STANDARD.encode([0u8; 3200]),
        STANDARD.encode(vec![0; MAX_CAPTURE + 2]),
    ] {
        assert!(pcm(&json!({"pcm":sample})).is_err())
    }
    assert!(transcript("../file").is_err());
    assert!(input(&json!({"text":"x","rate":10})).is_err());
    assert!(input(&json!({"text":"\0","rate":0})).is_err());
    assert!(input(&json!({"text":"x".repeat(381),"rate":0})).is_err());
    assert!(matching(&json!({"engine":"C:/bad.exe"}), "voice").is_err());
    let raw = wave(&[0, 0, 1, 1]);
    assert_eq!(&raw[0..4], b"RIFF");
    assert_eq!(&raw[8..12], b"WAVE");
    assert_eq!(raw.len(), 48)
}

#[test]
#[ignore = "Requires existing Microsoft system voices. Output to private memory only."]
fn voice_sapi_memory_only() -> Result<()> {
    let list = engines::list();
    let mut count = 0;
    for v in list.iter().filter(|v| v.mode == "voice") {
        let pcm = sapi::with_com(|| sapi::synthesize(v, "Test 1, 2, 3.", 0, &|| Ok(())))?;
        assert!(pcm.len() > 3200 && pcm.iter().any(|b| *b != 0));
        assert!(sapi::with_com(|| sapi::synthesize(v, "Test", 0, &|| bail!("cancelled"))).is_err());
        count += 1
    }
    assert!(count > 0);
    println!("Verified {count} local voices without playing audio.");
    Ok(())
}

#[test]
#[ignore = "Only the approved official Whisper archive and multilingual Tiny model, with synthetic SAPI PCM"]
fn voice_whisper_synthetic_roundtrip() -> Result<()> {
    roundtrip(whisper::Model::Tiny)
}

#[test]
#[ignore = "Requires approved whisper.cpp archive, Turbo Q5_0 and an offline SAPI voice. Synthetic in-memory PCM only."]
fn voice_turbo_synthetic_roundtrip() -> Result<()> {
    roundtrip(whisper::Model::Turbo)
}

fn roundtrip(selected: whisper::Model) -> Result<()> {
    let turbo = selected == whisper::Model::Turbo;
    let dir = tempfile::tempdir()?;
    let app = Service::open(
        dir.path().join("Dati"),
        dir.path().join("engine"),
        false,
        Box::new(|_| {}),
    )?;
    app.store(
        "profile",
        &json!({"value":{
            "name":"Test","zoom":100,"locale":"en","offline":true,"energy":"eco",
            "testSingleCpuThread":true
        }}),
    )?;
    assert_eq!(app.threads(), 1);
    let p = setting(&*app.conn()?, "project");
    let packages = std::path::PathBuf::from(
        std::env::var_os("EDEN_TEST_PACKAGES").context("Missing approved voice fixture")?,
    );
    for code in [
        "whisper",
        if turbo {
            "whisper-turbo"
        } else {
            "whisper-tiny"
        },
    ] {
        let item = crate::components::pin(code)?;
        let dest = app.download_path(item)?;
        let source = packages.join(string(item, "file"));
        if source != dest {
            ensure!(!dest.exists());
            std::fs::copy(source, dest)?;
        }
    }
    let available = app.voice_action("voice.inventory", &json!({"project":p}))?;
    assert_eq!(available["whisper"], !turbo);
    let recommended = available["engines"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| {
            e["mode"] == "dictation"
                && e["recommended"] == true
                && string(e, "id").starts_with("whisper-turbo:")
        })
        .count();
    assert_eq!(recommended, if turbo { 5 } else { 0 });
    let grant = app.voice_action(
        "voice.begin",
        &json!({"project":p,"consent":true,"input":true,"output":true}),
    )?;
    let inventory = engines::list();
    let mut done = 0;
    for (lang, prompt, expected) in [
        (
            "en",
            "This is a simple test. The sun is shining and the sky is blue.",
            "test",
        ),
        (
            "it",
            "Questa è una prova. Il cielo è azzurro e il sole splende.",
            "prova",
        ),
    ] {
        let Some(v) = inventory
            .iter()
            .find(|e| e.mode == "voice" && e.lang == lang)
        else {
            continue;
        };
        let speech=app.voice_action("voice.synthesize",&json!({"project":p,"session":grant["session"],"sequence":done*2+1,"consent":true,"engine":v.id,"rate":0,"text":prompt}))?;
        let wav = STANDARD.decode(string(&speech, "wav"))?;
        assert_eq!(&wav[..4], b"RIFF");
        let engine = if turbo {
            format!("whisper-turbo:{lang}")
        } else {
            "whisper".into()
        };
        let mut request = json!({"project":p,"session":grant["session"],"sequence":done*2+2,"consent":true,"engine":engine,"language":lang,"pcm":STANDARD.encode(&wav[44..])});
        let result = app.voice_action("voice.recognize", &request)?;
        println!(
            "Language {lang}. TTS {} ms, Whisper {} ms, transcript {}",
            speech["elapsed"], result["elapsed"], result["text"]
        );
        assert!(string(&result, "text").to_lowercase().contains(expected));
        request["sequence"] = (done * 2 + 1).into();
        assert!(app.voice_action("voice.recognize", &request).is_err());
        done += 1;
    }
    assert!(done > 0);
    app.voice_action(
        "voice.revoke",
        &json!({"project":p,"session":grant["session"]}),
    )?;
    assert!(app.voice.session.lock().unwrap().is_none());
    app.close();
    Ok(())
}
