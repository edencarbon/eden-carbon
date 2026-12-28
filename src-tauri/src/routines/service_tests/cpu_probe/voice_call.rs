//! One opt-in turn on the real local chat queue. The two SAPI outputs stay
//! in memory. No microphone, sound device, GUI or existing server is used.
use super::*;
use crate::{components, storage::relocate::pin_directories};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
use zeroize::Zeroizing;

const ITALIAN: &str = "Questa è una prova. Il cielo è azzurro e il sole splende.";
const PACKAGES: &str = "EDEN_TEST_PACKAGES";

#[test]
#[ignore = "Explicit offline SAPI Italian, Tiny and one approved GGUF on a single CPU thread"]
fn italian_tiny_gguf_turn() -> Result<()> {
    ensure!(
        std::env::var("EDEN_VOICE_CALL_CPU_TEST").as_deref() == Ok("1")
            && std::env::var_os(PACKAGES).is_some()
            && std::env::args_os().any(|arg| arg == "--ignored"),
        "Select this ignored test only and opt into the offline voice call fixture"
    );
    // exercise also requires --exact --test-threads=1, EDEN_ROUTINE_CPU_TEST
    // and EDEN_TEST_MODEL. It verifies the GGUF against the small allowlist,
    // sets a 60-second trial deadline and closes the worker even on failure.
    let _temp = pin_directories(&std::env::temp_dir())?;
    exercise(run)
}

fn import_tiny(trial: &Trial) -> Result<()> {
    let folder = PathBuf::from(std::env::var_os(PACKAGES).context(PACKAGES)?);
    ensure!(
        folder.is_absolute() && folder.file_name().is_some(),
        PACKAGES
    );
    let _parents = pin_directories(&folder)?;
    let parts = components::group("whisper")?;
    ensure!(parts == ["whisper", "whisper-tiny"]);
    // The real importer checks sizes and SHA-256 before publishing each
    // private copy. Hold both original files read-only, with no redirection
    // or cloud recall, until that verification has completed.
    let mut held = Vec::new();
    for code in &parts {
        let item = components::pin(code)?;
        let name = string(item, "file");
        ensure!(item["component"] == "package" && !name.contains(['/', '\\', ':']));
        let path = folder.join(name);
        let acceptable = |m: &fs::Metadata| {
            m.is_file()
                && m.file_attributes() & (0x400 | 0x1000 | 0x40000 | 0x400000) == 0
                && item["bytes"] == m.len()
        };
        ensure!(acceptable(&fs::symlink_metadata(&path)?), PACKAGES);
        let file = fs::File::options()
            .read(true)
            .share_mode(1)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .open(&path)?;
        ensure!(acceptable(&file.metadata()?), PACKAGES);
        held.push(file);
    }
    let _step = trial.app.begin_installer("whisper")?;
    ensure!(trial.app.import_packages("whisper", &folder)? == json!(parts));
    trial.in_time()
}

fn synthesize(
    app: &Arc<Service>,
    scope: &Value,
    reader: &str,
    seq: u64,
    text: &str,
) -> Result<Zeroizing<Vec<u8>>> {
    let mut audio = app.dispatch(
        "voice.synthesize",
        &json!({
            "project":scope["project"], "chat":scope["chat"], "session":scope["session"],
            "sequence":seq, "consent":true, "engine":reader, "rate":0, "text":text
        }),
    )?;
    let Value::String(wav) = audio["wav"].take() else {
        bail!("Missing in-memory SAPI audio")
    };
    let wav = Zeroizing::new(wav);
    let wave = Zeroizing::new(STANDARD.decode(wav.as_bytes())?);
    ensure!((44 + 3200..=44 + 30 * 32_000).contains(&wave.len()));
    let u32_at = |i: usize| u32::from_le_bytes(wave[i..i + 4].try_into().unwrap());
    ensure!(&wave[..4] == b"RIFF" && u32_at(4) as usize + 8 == wave.len());
    ensure!(&wave[8..16] == b"WAVEfmt " && u32_at(16) == 16);
    ensure!(wave[20..24] == [1, 0, 1, 0] && u32_at(24) == 16_000);
    ensure!(u32_at(28) == 32_000 && wave[32..36] == [2, 0, 16, 0]);
    ensure!(&wave[36..40] == b"data" && u32_at(40) as usize == wave.len() - 44);
    let pcm = &wave[44..];
    ensure!(pcm.len().is_multiple_of(2) && audio["duration"] == pcm.len() as u64 / 32);
    let mut samples = pcm
        .chunks_exact(2)
        .map(|p| i16::from_le_bytes([p[0], p[1]]));
    ensure!(samples.clone().any(|v| v > 128) && samples.any(|v| v < -128));
    Ok(wave)
}

// Trial::wait and Trial::snapshot expect a non-chat automation and no
// imported packages. A voice turn stores its answer in the assistant row.
fn reply(trial: &Trial, chat: &str, sent: &Value, transcript: &str) -> Result<String> {
    let job = id(sent, "id")?;
    let message = id(sent, "message")?;
    let app = &trial.app;
    loop {
        trial.in_time()?;
        ensure!(app.offline.load(SeqCst) && app.hardware.get().is_none());
        ensure!(!app.emergency.load(SeqCst) && !app.paused.load(SeqCst));
        let state: String = app.conn()?.query_row(
            "SELECT status FROM jobs WHERE project=? AND chat=? AND id=? AND kind='chat'",
            params![trial.project, chat, job],
            |row| row.get(0),
        )?;
        if state == "done" && app.active.lock().unwrap().is_none() {
            break;
        }
        ensure!(
            matches!(state.as_str(), "queued" | "running" | "done"),
            "Voice job ended in state {state}"
        );
        thread::sleep(Duration::from_millis(40));
    }
    trial.resident(true)?;
    trial.events(job, &["queued", "running", "done"])?;
    let view = app.dispatch("snapshot", &json!({}))?;
    ensure!(view["project"] == trial.project && view["chat"] == chat);
    ensure!(view["profile"]["offline"] == true && view["managedBusy"] == false);
    ensure!(view["jobs"].as_array().is_some_and(|jobs| jobs.len() == 1));
    let row = &view["jobs"][0];
    let spec = &row["spec"];
    ensure!(row["id"] == job && row["attempt"] == 1 && row["status"] == "done");
    ensure!(spec["voiceCall"] == true && spec["connection"].is_null() && spec["refs"] == json!([]));
    ensure!(spec["settings"]["model"] == trial.model && spec["settings"]["backend"] == "CPU");
    let metrics = &row["result"]["metrics"];
    ensure!(metrics["model"] == trial.model && metrics["backend"] == "CPU");
    ensure!(
        metrics["total"]
            .as_u64()
            .is_some_and(|n| (1..=2048).contains(&n))
    );
    let messages = view["messages"].as_array().context("Missing messages")?;
    ensure!(messages.len() == 2);
    let user = &messages[0];
    let answer = &messages[1];
    ensure!(user["role"] == "user" && user["status"] == "done" && user["id"] == spec["user"]);
    ensure!(user["text"] == transcript && spec["message"] == message);
    ensure!(answer["id"] == message && answer["role"] == "assistant" && answer["status"] == "done");
    let text = required(answer, "text", 1520)?;
    ensure!(text.chars().count() <= 380 && text.chars().any(char::is_alphanumeric));
    Ok(text.to_owned())
}

fn run(trial: &mut Trial) -> Result<()> {
    trial.idle()?;
    let app = &trial.app;
    let view = trial.snapshot()?;
    let chat = id(&view, "chat")?;
    let mut profile = view["profile"].clone();
    profile["locale"] = json!("it");
    profile["gpuMonitor"] = json!(false);
    app.store("profile", &json!({"value":profile}))?;
    ensure!(app.threads() == 1 && app.offline.load(SeqCst) && !app.gpu_monitor.load(SeqCst));
    let mut settings = crate::store::options(&*app.conn()?, &trial.project);
    settings["instructions"] = json!("Rispondi con una sola breve frase in italiano.");
    app.store(
        "options",
        &json!({"project":trial.project,"value":settings}),
    )?;
    import_tiny(trial)?;
    let scope = json!({"project":trial.project, "chat":chat});
    let inventory = app.dispatch("voice.inventory", &scope)?;
    ensure!(inventory["whisper"] == true);
    let engine = inventory["engines"]
        .as_array()
        .context("Missing voice inventory")?
        .iter()
        .find(|e| e["mode"] == "voice" && e["lang"] == "it" && !string(e, "id").contains(':'))
        .context("An offline Microsoft Italian SAPI voice is required")?;
    let reader = required(engine, "id", 64)?;
    let grant = app.dispatch(
        "voice.begin",
        &json!({
            "project":trial.project, "chat":chat, "input":true, "output":true, "consent":true,
            "call":true, "autoSend":true, "model":trial.model, "connection":null
        }),
    )?;
    let session = id(&grant, "session")?;
    let scope = json!({"project":trial.project, "chat":chat, "session":session});
    let outcome = (|| -> Result<()> {
        let voice = synthesize(app, &scope, reader, 1, ITALIAN)?;
        trial.in_time()?;
        let recognized = app.dispatch(
            "voice.recognize",
            &json!({
                "project":trial.project, "chat":chat, "session":session, "sequence":2,
                "consent":true, "engine":"whisper", "language":"it", "pcm":STANDARD.encode(&voice[44..])
            }),
        )?;
        drop(voice);
        let text = required(&recognized, "text", 16_384)?;
        ensure!(
            text.to_lowercase().contains("prova"),
            "Missing Italian test word"
        );
        trial.in_time()?;
        // Never inject a prompt here. Only the native, single-use caption
        // produced by the decoder above may authorize this queued turn.
        let sent = app.dispatch(
            "voice.call.send",
            &json!({
                "project":trial.project, "chat":chat, "session":session, "sequence":3,
                "consent":true, "model":trial.model, "connection":null
            }),
        )?;
        let answer = reply(trial, chat, &sent, text)?;
        trial.in_time()?;
        let _spoken = synthesize(app, &scope, reader, 4, &answer)?;
        trial.in_time()
    })();
    // Retire the grant even when a decoder or inference assertion failed.
    app.dispatch("voice.revoke", &scope)?;
    outcome?;
    ensure!(
        app.dispatch(
            "voice.synthesize",
            &json!({
                "project":trial.project, "chat":chat, "session":session, "sequence":5,
                "consent":true, "engine":reader, "rate":0, "text":ITALIAN
            })
        )
        .is_err(),
        "The revoked voice grant still accepts synthesis"
    );
    ensure!(app.hardware.get().is_none() && app.threads() == 1 && app.offline.load(SeqCst));
    Ok(())
}
