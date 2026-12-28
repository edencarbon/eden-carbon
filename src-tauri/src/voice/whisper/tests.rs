use super::*;

#[test]
fn turbo_repair_requires_intact_turbo_and_only_reports_the_shared_cli() {
    for engine in [None, Some("missing"), Some("blocked")] {
        for model in [None, Some("missing"), Some("blocked")] {
            let hint = repair_hint_with(|pin| match pin["id"].as_str() {
                Some(CLI) => engine,
                Some(TURBO) => model,
                id => panic!("unexpected package in Turbo repair: {id:?}"),
            });
            assert_eq!(hint, if model.is_none() { engine } else { None });
        }
    }
}

#[test]
fn turbo_has_five_recommended_languages_and_never_uses_an_engine_as_a_path() -> Result<()> {
    let list = turbo_engines().collect::<Vec<_>>();
    assert_eq!(list.len(), 5);
    for language in ["en", "it", "fr", "es", "de"] {
        let id = format!("whisper-turbo:{language}");
        assert!(list.contains(&json!({
            "id": id, "name":"Whisper Large v3 Turbo · CPU", "lang": language,
            "mode":"dictation", "recommended":true
        })));
        assert_eq!(decoder(&id, language)?, Some(Model::Turbo));
        assert_eq!(decoder("whisper", language)?, Some(Model::Tiny));
    }
    for (id, language) in [
        ("whisper-turbo:fr", "it"),
        ("whisper-turbo:it ", "it"),
        ("whisper-turbo:it:it", "it"),
        ("whisper-turbo:", ""),
        ("whisper-turbo:und", "und"),
        ("whisper-turbo:../../it", "it"),
        ("whisper-turbo", "en"),
        ("whisper-tiny", "en"),
        ("whisper", "-f"),
    ] {
        assert!(decoder(id, language).is_err(), "{id}");
    }
    assert_eq!(decoder(&"a".repeat(64), "und")?, None);
    Ok(())
}

#[test]
fn cli_and_each_model_are_independent_and_match_the_compiled_catalog() -> Result<()> {
    for model in [Model::Tiny, Model::Turbo] {
        let (code, expected) = model.pin();
        assert_eq!(pin(code)?["id"], expected);
        assert!(model.pair(|_, _| true));
        assert!(!model.pair(|name, _| name != "whisper"));
        assert!(!model.pair(|name, _| name != code));
    }
    assert_eq!(pin("whisper")?["id"], CLI);
    assert_eq!(
        pin("whisper-turbo")?["file"],
        "ggml-large-v3-turbo-q5_0.bin"
    );
    assert_eq!(pin("whisper-turbo")?["bytes"], 574_041_195_u64);
    assert!(Model::Turbo.pair(|name, _| name != "whisper-tiny"));
    assert!(Model::Tiny.pair(|name, _| name != "whisper-turbo"));
    assert_eq!(Model::Tiny.memory_limit(), 1 << 30);
    assert_eq!(Model::Turbo.memory_limit(), 2 << 30);
    Ok(())
}

#[test]
fn absent_or_partial_packages_do_not_appear_or_recreate_removed_folders() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    for model in [Model::Tiny, Model::Turbo] {
        assert!(!model.available(root));
    }
    assert_eq!(fs::read_dir(root)?.count(), 0);
    for code in ["whisper", "whisper-tiny", "whisper-turbo"] {
        let dir = root.join("Componenti").join("Pacchetti").join(code);
        fs::create_dir_all(&dir)?;
        let name = pin(code)?["file"].as_str().unwrap();
        fs::write(dir.join(name), b"incomplete fixture")?;
    }
    for model in [Model::Tiny, Model::Turbo] {
        assert!(!model.available(root));
    }
    Ok(())
}

#[test]
fn cpu_only_command_exchanges_audio_and_text_through_pipes() -> Result<()> {
    let stage = Path::new("temporary");
    let sys = Path::new("system").join("bin");
    let model = Path::new("fixture.bin");
    let cmd = command(stage, &sys, model, "it", 27)?;
    assert_eq!(cmd.get_program(), stage.join("whisper-cli.exe").as_os_str());
    assert_eq!(cmd.get_current_dir(), Some(stage));
    let args: Vec<_> = cmd.get_args().map(|arg| arg.to_str().unwrap()).collect();
    assert_eq!(
        args,
        [
            "-ng",
            "-nt",
            "-np",
            "-l",
            "it",
            "-t",
            "27",
            "-m",
            "fixture.bin",
            "-otxt",
            "-of",
            "-",
            "-f",
            "-"
        ]
    );
    assert!(command(stage, &sys, model, "-of", 1).is_err());
    Ok(())
}
