//! Explicit, offline Windows smoke tests. Fixtures are read only. The test
//! service has no window, job thread, persistent profile or audio endpoints.
use super::super::*;
use crate::{
    components::{VOICE_ARCHIVES, group},
    runtime::memory,
    util::{set, setting},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::collections::HashSet;
use std::sync::{Mutex, atomic::Ordering::SeqCst};
use zeroize::Zeroizing;

const ENV: &str = "EDEN_TEST_VOICE_ARCHIVES";
const SARA: [&str; 3] = ["voice-kit", "kokoro-lexicon", "kokoro-if-sara"];
const IT: &str = "Ciao, questa è una prova della voce italiana.";
const EN: &str = "Hello, this is a test of the English voice.";
const ES: &str = "Hola, esta es una prueba de la voz en español.";
const FR: &str = "Bonjour, ceci est un test de la voix française.";
// Use the same sentence within each language. An accidental fallback to
// the same voice must not pass merely because the sentences differ.
const SAMPLES: [(&str, &str); 7] = [
    ("kokoro:if_sara", IT),
    ("kokoro:im_nicola", IT),
    ("kokoro:af_heart", EN),
    ("kokoro:am_michael", EN),
    ("kokoro:ef_dora", ES),
    ("kokoro:em_alex", ES),
    ("kokoro:ff_siwis", FR),
];
static SERIAL: Mutex<()> = Mutex::new(());

#[test]
#[ignore = "EDEN_TEST_VOICE_ARCHIVES: seven pinned runtime archives and three Italian Kokoro assets"]
fn kokoro_italian_offline_worker() -> Result<()> {
    exercise(false)
}

#[test]
#[ignore = "EDEN_TEST_VOICE_ARCHIVES: all 18 pinned files and seven sequential CPU voice checks"]
fn kokoro_full_install_offline_worker() -> Result<()> {
    exercise(true)
}

fn exercise(full: bool) -> Result<()> {
    let _serial = SERIAL
        .lock()
        .map_err(|_| anyhow::anyhow!("voice fixture busy"))?;
    let input = PathBuf::from(std::env::var_os(ENV).context(ENV)?);
    let temp_parent = std::env::temp_dir();
    // Reject relative, remote, linked, inaccessible and recall-on-open paths.
    // The test may read only the named files, never scan a profile or folder.
    ensure!(input.is_absolute() && input.file_name().is_some(), ENV);
    let _source_dirs = pin_directories(&input)?;
    let _temp_dirs = pin_directories(&temp_parent)?;
    let canonical = |path: &Path| -> Result<PathBuf> {
        Ok(PathBuf::from(
            path.canonicalize()?.to_str().context(ENV)?.to_lowercase(),
        ))
    };
    ensure!(
        !canonical(&temp_parent)?.starts_with(canonical(&input)?),
        ENV
    );
    ensure!(
        memory::has_room((2_u64 << 30) + memory::HEADROOM)?,
        "Insufficient RAM or commit headroom for the Kokoro CPU worker"
    );
    let codes = if full {
        group("voice-kit")?
    } else {
        [VOICE_ARCHIVES.as_slice(), SARA.as_slice()].concat()
    };
    let voices = if full { &SAMPLES[..] } else { &SAMPLES[..1] };
    ensure!(codes.len() == if full { 18 } else { 10 }, INVALID);
    let mut styles = HashSet::new();
    for &(engine, _) in voices {
        let code = engine.replace([':', '_'], "-");
        ensure!(
            codes.contains(&code.as_str()) && styles.insert(engine),
            INVALID
        );
    }
    let mut required = 200_u64 << 20;
    for code in &codes {
        required = required
            .checked_add(pin(code)?["bytes"].as_u64().context(INVALID)?)
            .context(INVALID)?;
    }
    space_ok(&temp_parent, required)?;

    let (temp, app) = crate::voice::isolated_voice_fixture()?;
    app.offline.store(true, SeqCst);
    ensure!(app.root == temp.path() && app.worker_exit.lock().unwrap().is_none());
    ensure!(app.parent_window.lock().unwrap().is_none() && app.suspend_gpu_monitor);
    ensure!(!app.gpu_monitor.load(SeqCst) && app.hardware.get().is_none());
    set(
        &*app.conn()?,
        "profile",
        &json!({"locale":"it", "offline":true, "gpuMonitor":false, "energy":"eco"}),
    )?;
    let result = (|| -> Result<()> {
        import_verified(&app, &input, codes)?;
        if full {
            let args = json!({"code":"voice-kit", "consent":true});
            let receipt = app.component_action("component.install", &args)?;
            ensure!(receipt["hash"] == VOICE_MANIFEST_SHA256, INVALID);
            ensure!(
                app.component_action("component.verify", &args)? == VOICE.success,
                INVALID
            );
        } else {
            // Exercise the real assembler without requiring an unrelated
            // Whisper model or the other voices. Only a pinned tree can run.
            assemble_fixture(&app)?;
        }
        ensure!(app.voice_runtime_present());
        // Run the real worker once per selected style. Discard each WAV
        // before starting the next one. Only ephemeral PCM digests survive.
        let mut signals = HashSet::new();
        for &(engine, text) in voices {
            let signal = speak(&app, engine, text)
                .with_context(|| format!("Offline synthesis failed for {engine}"))?;
            ensure!(signals.insert(signal), "Identical PCM for {engine}");
        }
        ensure!(app.offline.load(SeqCst) && app.hardware.get().is_none());
        ensure!(app.transfers.lock().unwrap().is_empty());
        let count: i64 = app.conn()?.query_row(
            "SELECT (SELECT count(*) FROM jobs) + (SELECT count(*) FROM messages)",
            [],
            |row| row.get(0),
        )?;
        ensure!(count == 0, "Unexpected chat activity");
        Ok(())
    })();
    // This fixture never starts Service::open or a background job loop.
    // Release its private lock before explicitly cleaning up the test directory.
    app.voice.revoke_all();
    drop(app);
    temp.close()?;
    result
}

fn import_verified(app: &Service, input: &Path, codes: Vec<&str>) -> Result<()> {
    let _step = app.begin_installer("voice-kit")?;
    let mut held = Vec::new();
    let mut buffer = vec![0; BLOCK];
    for code in &codes {
        let item = pin(code)?;
        let file = string(item, "file");
        ensure!(
            item["component"] == "package"
                && item["external"] != true
                && safe_name(file)
                && !file.contains('/'),
            INVALID
        );
        // Keep the exact, digest-checked sources locked while the native
        // importer copies and independently verifies its private copies.
        held.push(
            verified_file(
                &input.join(file),
                item["bytes"].as_u64().context(INVALID)?,
                string(item, "id"),
                &|| true,
                &mut buffer,
            )
            .with_context(|| format!("Missing or invalid Kokoro test input: {code}"))?,
        );
    }
    let expected = json!(codes);
    ensure!(app.import_parts(codes, input)? == expected, INVALID);
    Ok(())
}

fn assemble_fixture(app: &Service) -> Result<()> {
    let _step = app.begin_installer("voice-kit")?;
    let base = app.component_dir()?;
    let _parents = pin_directories(&base)?;
    let mut tree = Assembly::new(location(&app.root), VOICE)?;
    assemble(app, &mut tree)?;
    let data = manifest(&tree.files)?;
    ensure!(hash(&data) == VOICE_MANIFEST_SHA256, INVALID);
    let mut file = create_file(&base.join(VOICE.manifest))?;
    file.write_all(&data)?;
    file.sync_all()?;
    drop(file);
    validate(app, &app.root, VOICE)
}

fn speak(app: &Service, engine: &str, text: &str) -> Result<String> {
    // No voice.inventory (SAPI), call, dictation or audio playback. This
    // output-only session invokes Kokoro via the supervised production worker.
    let project = setting(&*app.conn()?, "project");
    let grant = app.voice_action(
        "voice.begin",
        &json!({"project":project,"consent":true,"input":false,"output":true}),
    )?;
    let session = string(&grant, "session");
    ensure!(!session.is_empty());
    let result = app.voice_action(
        "voice.synthesize",
        &json!({
            "project":project,"session":session,"sequence":1,"consent":true,
            "engine":engine,"text":text,"rate":0
        }),
    );
    app.voice_action(
        "voice.revoke",
        &json!({"project":project,"session":session}),
    )?;
    let mut reply = result?;
    let Value::String(encoded) = reply["wav"].take() else {
        anyhow::bail!("Kokoro returned no audio");
    };
    let encoded = Zeroizing::new(encoded);
    let wav = Zeroizing::new(STANDARD.decode(encoded.as_bytes())?);
    check_audio(&wav, reply["duration"].as_u64().context(INVALID)?)?;
    Ok(hash(&wav[44..]))
}

// Independent RIFF parsing. Silence, constant output, truncated frames and
// 16 kHz Windows speech cannot accidentally pass as 24 kHz Kokoro audio.
fn check_audio(wav: &[u8], duration: u64) -> Result<()> {
    ensure!(wav.len() >= 44 && wav.len() <= 44 + 90 * 48_000);
    let le32 = |at: usize| u32::from_le_bytes(wav[at..at + 4].try_into().unwrap());
    ensure!(&wav[..4] == b"RIFF" && le32(4) as usize + 8 == wav.len());
    ensure!(&wav[8..16] == b"WAVEfmt " && le32(16) == 16);
    ensure!(wav[20..24] == [1, 0, 1, 0] && le32(24) == 24_000);
    ensure!(le32(28) == 48_000 && wav[32..36] == [2, 0, 16, 0]);
    ensure!(&wav[36..40] == b"data" && le32(40) as usize == wav.len() - 44);
    let pcm = &wav[44..];
    ensure!(pcm.len().is_multiple_of(2) && duration == pcm.len() as u64 / 48);
    ensure!(
        (250..=20_000).contains(&duration),
        "Unexpected speech duration"
    );
    let (mut positive, mut negative) = (0, 0);
    for pair in pcm.chunks_exact(2) {
        let value = i16::from_le_bytes([pair[0], pair[1]]);
        if value > 128 {
            positive += 1;
        } else if value < -128 {
            negative += 1;
        }
    }
    ensure!(
        positive >= 240 && negative >= 240,
        "No usable speech signal"
    );
    Ok(())
}
