//! Optional Windows OCR interoperability check. Only synthetic grayscale input
//! produced below. No display, picker, clipboard, font, image or audio APIs.
use super::*;
use std::cell::Cell;

const WIDTH: usize = 256;
const HEIGHT: usize = 192;

// Draw a small sans-serif specimen directly into one byte per pixel. No
// drawing context or user-installed font is needed. The bottom line is a
// positive control before it is permanently covered with the UI's #111.
fn specimen() -> Vec<u8> {
    let mut gray = vec![255; WIDTH * HEIGHT];
    for (word, y0) in [("HELLO", 24), ("FILE", 118)] {
        for (index, letter) in word.bytes().enumerate() {
            let x0 = 28 + index * 40;
            for y in 0..48 {
                for x in 0..32 {
                    let top = y < 6;
                    let middle = (21..27).contains(&y);
                    let bottom = y >= 42;
                    let ink = match letter {
                        b'H' => !(6..26).contains(&x) || middle,
                        b'E' => x < 6 || top || bottom || (middle && x < 28),
                        b'F' => x < 6 || top || (middle && x < 28),
                        b'L' => x < 6 || bottom,
                        b'I' => (13..19).contains(&x) || ((top || bottom) && (5..27).contains(&x)),
                        b'O' => {
                            let dx = x as i32 * 2 - 31;
                            let dy = y as i32 * 2 - 47;
                            let inside =
                                |w: i32, h: i32| dx * dx * h * h + dy * dy * w * w <= w * w * h * h;
                            inside(32, 48) && !inside(20, 36)
                        }
                        _ => unreachable!(),
                    };
                    if ink {
                        gray[(y0 + y) * WIDTH + x0 + x] = 0;
                    }
                }
            }
        }
    }
    gray
}

fn mask(gray: &mut [u8]) {
    for row in gray.chunks_exact_mut(WIDTH).skip(104).take(72) {
        row[14..193].fill(17);
    }
}

#[test]
fn desktop_specimen_has_two_separate_fields_and_opaque_cover() {
    let mut gray = specimen();
    let before = gray.clone();
    assert!(gray[..WIDTH * 96].contains(&0));
    assert!(gray[WIDTH * 96..].contains(&0));
    mask(&mut gray);
    assert_eq!(&gray[..WIDTH * 96], &before[..WIDTH * 96]);
    assert!(!gray[WIDTH * 96..].contains(&0));
    assert_ne!(hash(&before), hash(&gray));
    for row in gray.chunks_exact(WIDTH).skip(104).take(72) {
        assert!(row[14..193].iter().all(|v| *v == 17));
    }
}

struct Shutdown(Arc<Service>);
fn open(root: &std::path::Path) -> Result<Shutdown> {
    Ok(Shutdown(Service::open(
        root.to_owned(),
        root.join("NoEngine"),
        true,
        Box::new(|_| {}),
    )?))
}
impl Drop for Shutdown {
    fn drop(&mut self) {
        self.0.close();
        self.0.wait_for_worker_exit(Duration::from_secs(2));
    }
}

fn reviewed_read(app: &Arc<Service>, scope: &Value, language: &str, gray: &[u8]) -> Result<Value> {
    let mut args = json!({
        "project":scope["project"], "chat":scope["chat"], "source":"file",
        "width":WIDTH, "height":HEIGHT, "language":language, "consent":true,
    });
    let mut begin = args.clone();
    begin["reviewed"] = true.into();
    begin["sha256"] = hash(gray).into();
    let ok = app.dispatch("desktop.begin", &begin)?;
    args["session"] = ok["session"].clone();
    args["gray"] = STANDARD.encode(gray).into();
    Ok(args)
}

fn recognized(answer: &Value) -> Result<String> {
    let rows = answer["lines"].as_array().context("Missing OCR rows")?;
    let mut text = String::new();
    for row in rows {
        text.extend(
            row.as_str()
                .context("Missing OCR text")?
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .map(|c| c.to_ascii_uppercase()),
        );
    }
    Ok(text)
}

#[test]
#[ignore = "Explicit EDEN_DESKTOP_OCR_TEST=1 and a local English or Italian Windows OCR pack"]
fn synthetic_windows_ocr() -> Result<()> {
    ensure!(
        std::env::var("EDEN_DESKTOP_OCR_TEST").as_deref() == Ok("1"),
        "Explicit opt-in required for synthetic Windows OCR"
    );
    let temp = tempfile::tempdir()?;
    // Preconfigure an empty, test-owned store before even starting the worker.
    // The pixel buffers exist exclusively in memory. The only persisted user
    // action is a synthetic unsent draft inside this temporary store.
    let scope = {
        let db = crate::store::init(temp.path())?;
        let mut profile = setting(&db, "profile");
        profile["offline"] = true.into();
        profile["gpuMonitor"] = false.into();
        crate::util::set(&db, "profile", &profile)?;
        let p = setting(&db, "project");
        let project = p.as_str().context("Missing synthetic project")?;
        json!({"project":project, "chat":setting(&db, &format!("chat:{project}"))})
    };
    let guard = open(temp.path())?;
    let app = &guard.0;
    let (p, ch) = (id(&scope, "project")?, id(&scope, "chat")?);
    ensure!(
        app.offline.load(SeqCst) && !app.gpu_monitor.load(SeqCst),
        "Unexpected profile"
    );
    let inventory = app.dispatch("desktop.inventory", &scope)?;
    let tags = inventory["languages"].as_array().context(MISSING)?;
    let language = ["en", "it"]
        .into_iter()
        .find_map(|lang| {
            tags.iter().filter_map(Value::as_str).find(|candidate| {
                candidate
                    .split('-')
                    .next()
                    .is_some_and(|tag| tag.eq_ignore_ascii_case(lang))
            })
        })
        .context("No installed English or Italian Windows OCR pack. No download attempted.")?;
    ensure!(
        inventory["edge"].as_u64().unwrap_or(0) >= WIDTH as u64,
        INVALID
    );
    let mut data = specimen();
    let read = |bytes: &[u8]| reviewed_read(app, &scope, language, bytes);
    let revoke = |req: &Value| {
        app.dispatch(
            "desktop.revoke",
            &json!({"project":p, "chat":ch, "session":req["session"]}),
        )
    };
    let denied = |req: &Value| {
        assert!(app.dispatch("desktop.recognize", req).is_err());
    };

    // The original must actually be readable, including the field to redact.
    let original = read(&data)?;
    let both = app.dispatch("desktop.recognize", &original)?;
    ensure!(
        recognized(&both)? == "HELLOFILE",
        "OCR missed the positive control"
    );
    denied(&original);
    revoke(&original)?;
    let mut draft = json!({
        "project":p,"chat":ch,"session":original["session"],"confirm":true,"locale":"en",
        "expected":{"title":"Nuova chat","draft":"","refs":[]},"text":"HELLO"
    });
    assert!(app.dispatch("desktop.draft", &draft).is_err());

    // An old unmasked frame must never reach WinRT with a new approval.
    mask(&mut data);
    let mut changed = read(&data)?;
    let correct = changed["gray"].clone();
    changed["gray"] = original["gray"].clone();
    denied(&changed);
    changed["gray"] = correct;
    denied(&changed); // failed recognition consumed the permit

    let ticket = read(&data)?;
    let sibling = app.dispatch("chat.new", &json!({"project":p}))?;
    app.dispatch("chat.select", &scope)?;
    denied(&ticket);
    let ticket = read(&data)?;
    app.dispatch("chat.select", &json!({"project":p,"chat":sibling["id"]}))?;
    app.dispatch("chat.select", &scope)?;
    denied(&ticket);

    for action in ["pause", "stop"] {
        let ticket = read(&data)?;
        app.dispatch("global", &json!({"action":action}))?;
        denied(&ticket);
        assert!(read(&data).is_err());
        app.dispatch("global", &json!({"action":"resume"}))?;
        denied(&ticket);
    }

    // Deterministically revoke at the first cancellation check after WinRT
    // RecognizeAsync. No sleeps, deadlines tied to machine speed or UI input.
    // ocr::read checks once before initialization and once before that call.
    let interrupted = read(&data)?;
    let run = app.desktop.start(p, ch, &interrupted)?;
    let checks = Cell::new(0);
    let cancelled = ocr::read(run.frame(&interrupted)?, || {
        checks.set(checks.get() + 1);
        if checks.get() == 3 {
            assert!(revoke(&interrupted).is_ok());
        }
        run.cancelled()
    });
    assert!(run.cancelled() && checks.get() == 3);
    assert_eq!(cancelled.unwrap_err().to_string(), CANCELLED);
    assert!(
        app.desktop
            .finish(p, ch, id(&interrupted, "session")?)
            .is_err()
    );

    // A fresh user approval reads only the visible word. A late destination
    // edit must also be detected before any draft change is committed.
    let masked = read(&data)?;
    let visible = app.dispatch("desktop.recognize", &masked)?;
    ensure!(
        recognized(&visible)? == "HELLO",
        "Unexpected OCR result after masking"
    );
    draft["session"] = masked["session"].clone();
    draft["text"] = visible["lines"]
        .as_array()
        .context(EMPTY)?
        .iter()
        .filter_map(Value::as_str)
        .collect::<Vec<_>>()
        .join("\n")
        .into();
    draft["confirm"] = false.into();
    assert!(app.dispatch("desktop.draft", &draft).is_err());
    draft["confirm"] = true.into();
    app.dispatch(
        "draft",
        &json!({"project":p,"chat":ch,"text":"Prior","refs":[]}),
    )?;
    assert_eq!(
        app.dispatch("desktop.draft", &draft)
            .unwrap_err()
            .to_string(),
        CHANGED
    );
    draft["expected"]["draft"] = "Prior".into();
    app.dispatch("desktop.draft", &draft)?;
    assert!(app.dispatch("desktop.draft", &draft).is_err());
    {
        let db = app.conn()?;
        let saved: String =
            db.query_row("SELECT draft FROM chats WHERE id=?", [ch], |r| r.get(0))?;
        assert_eq!(saved, format!("Prior\n\n{}", quote(&draft)?));
        let unexpected: i64 = db.query_row(
            "SELECT (SELECT count(*) FROM messages) + (SELECT count(*) FROM jobs)
             + (SELECT count(*) FROM chats WHERE id<>? AND draft<>'')",
            [ch],
            |r| r.get(0),
        )?;
        assert_eq!(unexpected, 0);
    }
    assert!(app.desktop.session.lock().unwrap().is_none());
    // Shutdown invalidates a running approval even when the user reopens the
    // same test archive. A rejected replay cannot activate the OCR engine.
    let outstanding = read(&data)?;
    let pending = app.desktop.start(p, ch, &outstanding)?;
    drop(guard);
    assert!(pending.cancelled());
    let reopened = open(temp.path())?;
    assert!(reopened.0.offline.load(SeqCst));
    assert!(
        reopened
            .0
            .dispatch("desktop.recognize", &outstanding)
            .is_err()
    );
    assert!(reopened.0.desktop.mta.lock().unwrap().is_none());
    let retained: String =
        reopened
            .0
            .conn()?
            .query_row("SELECT draft FROM chats WHERE id=?", [ch], |r| r.get(0))?;
    assert_eq!(retained, format!("Prior\n\n{}", quote(&draft)?));
    drop(reopened);
    temp.close()?;
    Ok(())
}
