//! No GPU, Python installation or real model is needed to exercise the
//! launcher's process contract and interrupt the actual file verifier.
use super::*;
use std::{cell::Cell, ffi::OsStr, fs, path::Path};

fn candidate(root: &Path) -> Candidate {
    Candidate {
        id: hash(b"example"),
        name: "example".into(),
        bytes: 7,
        path: root.join("example.basalt"),
        hybrid: false,
    }
}

#[test]
fn basalt_launcher_and_python_children_disable_bytecode_writes() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let item = candidate(root);
    let plan = Plan {
        id: item.id.clone(),
        parallel: 1,
        context: 8192,
        reasoning: "none".into(),
    };
    let model = LocalModel {
        id: item.name.clone(),
        port: 8082,
        pid: 0,
        token: String::new(),
        generation: new_id(),
    };
    let cmd = command(root, &item, &plan, &model)?;
    let options = cmd
        .get_args()
        .take_while(|arg| *arg != "-c")
        .collect::<Vec<_>>();
    for flag in ["-I", "-S", "-B"] {
        assert!(options.contains(&OsStr::new(flag)), "missing {flag}");
    }
    let runtime = root.join("Componenti").join(BASALT);
    assert_eq!(cmd.get_current_dir(), Some(runtime.as_path()));
    assert_eq!(cmd.get_program(), runtime.join(PYTHON).as_os_str());
    let no_cache = cmd
        .get_envs()
        .find(|(key, _)| *key == "PYTHONDONTWRITEBYTECODE")
        .and_then(|(_, value)| value);
    assert_eq!(no_cache, Some(OsStr::new("1")));
    Ok(())
}

#[test]
fn basalt_interrupted_verification_is_cancelled_even_after_a_quick_resume() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let item = candidate(temp.path());
    fs::write(&item.path, b"example")?;
    for failure in [RUNTIME_FAILED, MODEL_FAILED] {
        let paused = Cell::new(true);
        // The digest sees one pause. It will already have cleared if the
        // caller only polls the current state after the reader returns.
        let keep = || !paused.replace(false);
        let reported = Cell::new(0);
        let result = verify_input(&keep, failure, |check| {
            item.lock(check, &|n| reported.set(n))
        });
        assert_eq!(reported.get(), 0);
        assert!(keep());
        assert_eq!(format!("{:#}", result.unwrap_err()), "Avvio annullato");
    }
    Ok(())
}

#[test]
fn basalt_verification_retains_locks_and_hides_internal_errors() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let item = candidate(temp.path());
    fs::write(&item.path, b"example")?;
    let reported = Cell::new(0);
    let handle = verify_input(&|| true, MODEL_FAILED, |check| {
        item.lock(check, &|n| reported.set(n))
    })?;
    assert_eq!(reported.get(), item.bytes);
    assert!(File::options().write(true).open(&item.path).is_err());
    drop(handle);
    fs::write(&item.path, b"changed")?;
    let error =
        verify_input(&|| true, MODEL_FAILED, |check| item.lock(check, &|_| {})).unwrap_err();
    assert_eq!(
        format!("{error:#}"),
        "Verifica del modello Basalt non riuscita"
    );
    let error = verify_input(&|| true, RUNTIME_FAILED, |check| {
        verified(temp.path(), BASALT, &[PYTHON, EXE], check)
    })
    .unwrap_err();
    assert_eq!(
        format!("{error:#}"),
        "Verifica del runtime Basalt non riuscita"
    );
    Ok(())
}

#[test]
fn basalt_model_read_reports_chunks_and_the_last_partial_block() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let mut item = candidate(temp.path());
    let chunk = 32 * 1024 * 1024;
    let bytes = vec![3; chunk + 123];
    item.id = hash(&bytes);
    item.bytes = bytes.len() as u64;
    fs::write(&item.path, bytes)?;
    let reports = std::cell::RefCell::new(Vec::new());
    let _locked = item.lock(&|| true, &|n| reports.borrow_mut().push(n))?;
    assert_eq!(reports.into_inner(), [chunk as u64, item.bytes]);
    Ok(())
}

#[test]
fn nano_launcher_passes_the_chosen_context_and_keeps_turn_checkpoints() -> Result<()> {
    let temp = tempfile::tempdir()?;
    let root = temp.path();
    let mut item = candidate(root);
    item.hybrid = true;
    let plan = Plan {
        id: item.id.clone(),
        parallel: 1,
        context: 100000,
        reasoning: "high".into(),
    };
    let model = LocalModel {
        id: item.name.clone(),
        port: 8082,
        pid: 0,
        token: String::new(),
        generation: new_id(),
    };
    let cmd = command(root, &item, &plan, &model)?;
    let args: Vec<_> = cmd.get_args().collect();
    for pair in [
        ["--max-context", "100000"],
        ["--max-running", "1"],
        ["--ram-reserve-mib", "12288"],
        ["--vram-reserve-mib", "4096"],
        ["--checkpoint-pool-mib", "1024"],
        ["--spec", "4"],
    ] {
        assert!(
            args.windows(2).any(|p| p[0] == pair[0] && p[1] == pair[1]),
            "{pair:?}"
        );
    }
    assert!(!args.contains(&OsStr::new("--resident-budget-gib")));
    Ok(())
}
